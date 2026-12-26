const WorkflowDefinition = require('../models/WorkflowDefinition');

class WorkflowTransitionError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = 'WorkflowTransitionError';
    this.status = status;
  }
}

async function getPinnedWorkflow(task) {
  if (!task.workflow) throw new WorkflowTransitionError('Task has no pinned workflow definition', 409);
  const workflow = await WorkflowDefinition.findById(task.workflow).lean();
  if (!workflow || Number(workflow.version) !== Number(task.workflowVersion)) {
    throw new WorkflowTransitionError('The workflow version pinned to this task is unavailable', 409);
  }
  return workflow;
}

/** Validate and resolve a single transition using the task's pinned version. */
async function resolveTransition(task, { to, role, hasEvidence = false, note = '' }) {
  const workflow = await getPinnedWorkflow(task);
  const from = task.currentStage?.key;
  const transition = (workflow.transitions || []).find((item) => item.from === from && item.to === to);
  if (!transition) throw new WorkflowTransitionError(`Transition ${from || '(unset)'} → ${to} is not allowed by workflow version ${workflow.version}`);
  if (transition.permittedRoles?.length && !transition.permittedRoles.includes(role)) {
    throw new WorkflowTransitionError('Your role is not permitted to perform this transition', 403);
  }
  const stage = workflow.stages.find((item) => item.key === to);
  if (!stage) throw new WorkflowTransitionError('Destination stage is not part of the pinned workflow', 409);
  if (stage.permittedRoles?.length && !stage.permittedRoles.includes(role)) {
    throw new WorkflowTransitionError('Your role is not permitted in the destination stage', 403);
  }
  if (transition.requiresEvidence && !hasEvidence) throw new WorkflowTransitionError('Evidence is required before this transition');
  if (transition.requiresNote && !String(note).trim()) throw new WorkflowTransitionError('A note is required for this transition');
  return { workflow, stage, transition };
}

async function resolveNextTransition(task, { role, hasEvidence = false, note = '' }) {
  const workflow = await getPinnedWorkflow(task);
  const current = task.currentStage?.key;
  const candidates = (workflow.transitions || []).filter((transition) => transition.from === current && (!transition.permittedRoles?.length || transition.permittedRoles.includes(role)));
  if (candidates.length !== 1) {
    if (candidates.length > 1) throw new WorkflowTransitionError('Workflow has multiple eligible next stages; administrator configuration must disambiguate them', 409);
    throw new WorkflowTransitionError(`No workflow transition from ${current || '(unset)'} is permitted for this role`, 403);
  }
  return resolveTransition(task, { to: candidates[0].to, role, hasEvidence, note });
}

function resolveIssueTransition(workflow, { from, to, role, note = '' }) {
  const transition = (workflow.issueTransitions || []).find((item) => item.from === from && item.to === to);
  if (!transition) throw new WorkflowTransitionError(`Issue transition ${from} → ${to} is not configured for this scheme`);
  if (transition.permittedRoles?.length && !transition.permittedRoles.includes(role)) throw new WorkflowTransitionError('Your role is not permitted to perform this issue transition', 403);
  if (transition.requiresNote && !String(note).trim()) throw new WorkflowTransitionError('A note is required for this issue transition');
  return transition;
}

function validateWorkflow(definition) {
  const errors = WorkflowDefinition.validateDefinition(definition);
  if (!Array.isArray(definition.transitions) || !definition.transitions.length) errors.push('At least one allowed task transition is required');
  const issueStates = new Set(['new', 'open', 'escalated', 'corrective_action', 'verification', 'closed']);
  const issueEdges = new Set();
  for (const transition of definition.issueTransitions || []) {
    const edge = `${transition.from}->${transition.to}`;
    if (!issueStates.has(transition.from) || !issueStates.has(transition.to)) errors.push(`Issue transition ${edge} uses an unknown state`);
    if (issueEdges.has(edge)) errors.push(`Issue transition ${edge} is duplicated`);
    issueEdges.add(edge);
  }
  if (!(definition.issueTransitions || []).some((transition) => transition.from === 'new' && transition.to === 'open')) errors.push('Issue workflow must allow new → open registration');
  if (!definition.evidenceRequirements || typeof definition.evidenceRequirements !== 'object') errors.push('Evidence requirements must be configured');
  return errors;
}

module.exports = { resolveTransition, resolveNextTransition, resolveIssueTransition, validateWorkflow, getPinnedWorkflow, WorkflowTransitionError };
