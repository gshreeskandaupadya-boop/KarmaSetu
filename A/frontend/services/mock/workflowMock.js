import {
  appendAuditInternal,
  emitDataChange,
  getDb,
  mockDelay,
  nowIso,
  uid,
  withMutex,
} from './db';
import { requireActor } from './session';
import { assertRole, cleanTimeLimitHours, syncWorkflowEvidenceSummary } from './engine';
import { ApiError, conflictError, notFoundError, validationError } from '../errors';
import { evidenceSummaryText, normalizeEvidenceRules } from '../../../../C/frontend/services/shared/evidenceRules';
import { STAGES_FOR_BUILDER } from '../shared/constants';
import { normalizeStageKey } from '../shared/format';

const BUILDER_KEYS = ['assigned', 'in_progress', 'submitted', 'review', 'correction', 'verification', 'closed'];
const ALLOWED_ROLES_BY_STAGE = {
  assigned: ['Officer'],
  in_progress: ['Worker'],
  submitted: ['Worker', 'Supervisor'],
  review: ['Supervisor'],
  correction: ['Worker'],
  verification: ['Supervisor'],
  closed: ['Officer'],
};

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeEvidenceRulesForInput(input = {}) {
  const src = input.evidenceRules || input.requiredEvidenceRules || {};
  const base = typeof src === 'object' ? src : {};
  const merged = {
    minPhotos: base.minPhotos ?? input.minPhotos ?? 2,
    requireLocation: base.requireLocation ?? input.requireLocation ?? true,
    requireRemark: base.requireRemark ?? input.requireRemark ?? true,
    maxSizeMb: 5,
  };
  const minPhotos = Number(merged.minPhotos);
  const normalized = normalizeEvidenceRules({
    minPhotos: Number.isFinite(minPhotos) ? minPhotos : 0,
    requireLocation: Boolean(merged.requireLocation),
    requireRemark: Boolean(merged.requireRemark),
    maxSizeMb: 5,
  });
  return normalized;
}

function findStageByKey(wf, key) {
  return (wf?.stages || []).find((s) => normalizeStageKey(s.key || s.label) === key || s.key === key);
}

function publicWorkflow(wf, schemesById = {}) {
  if (!wf) return null;
  const rules = normalizeEvidenceRules(wf.evidenceRules || {});
  const scheme = schemesById[wf.schemeId];
  return {
    ...deepClone(wf),
    evidenceRules: rules,
    requiredEvidence: evidenceSummaryText(rules),
    isLive: wf.status === 'published' && Boolean(wf.isActive),
    statusLabel: wf.status === 'published' ? `v${wf.version} is live` : `Draft v${wf.version}`,
    schemeName: scheme?.name || wf.schemeName || 'VB-G RAM G',
    reviewChecklist: Array.isArray(wf.reviewChecklist) && wf.reviewChecklist.length
      ? [...wf.reviewChecklist]
      : ['Photos are clear', 'Work completed to specification', 'Area is clean and safe'],
  };
}

function normalizeStagesFromInput(wf, inputStages) {
  const existing = Array.isArray(inputStages) && inputStages.length ? inputStages : wf?.stages || [];
  const rulesSummary = evidenceSummaryText(wf.evidenceRules);
  return BUILDER_KEYS.map((key, idx) => {
    const found =
      existing.find((s) => s.key === key) ||
      existing.find((s) => normalizeStageKey(s.key || s.label) === key) ||
      STAGES_FOR_BUILDER.find((s) => s.key === key) ||
      {};
    const baseDef = STAGES_FOR_BUILDER.find((s) => s.key === key) || {};
    const defaultSla = Number(found.slaHours ?? found.sla ?? baseDef.slaHours);
    const responsibleRole = found.responsibleRole || found.role || baseDef.responsibleRole || ALLOWED_ROLES_BY_STAGE[key]?.[0] || 'Worker';
    let approveTo = found.approveTo !== undefined ? found.approveTo : baseDef.approveTo || '';
    let rejectTo = found.rejectTo !== undefined ? found.rejectTo : baseDef.rejectTo || '';
    if (key === 'assigned') approveTo = 'in_progress';
    if (key === 'in_progress') approveTo = 'submitted';
    if (key === 'submitted') approveTo = 'review';
    if (key === 'review' && approveTo !== 'verification') approveTo = 'verification';
    if (key === 'review' && rejectTo !== 'correction') rejectTo = 'correction';
    if (key === 'correction') approveTo = 'verification';
    if (key === 'verification' && approveTo !== 'closed') approveTo = 'closed';
    if (key === 'verification' && rejectTo !== 'correction') rejectTo = 'correction';
    if (key === 'closed') {
      approveTo = 'closed';
      rejectTo = 'correction';
    }

    return {
      key,
      label: found.label || baseDef.label || STAGES_FOR_BUILDER[idx]?.label || key,
      responsibleRole,
      role: responsibleRole,
      slaHours: key === 'closed' ? null : Number.isFinite(defaultSla) ? defaultSla : 0,
      slaLabel: key === 'closed' ? '—' : `${Number.isFinite(defaultSla) ? defaultSla : 0} h`,
      approveTo,
      rejectTo,
      escalationTarget: found.escalationTarget || (key === 'review' || key === 'verification' ? 'Officer' : 'Officer'),
      requiredEvidence:
        key === 'assigned'
          ? '—'
          : key === 'closed'
            ? '—'
            : rulesSummary || 'Required evidence',
      evidenceSummary: key === 'assigned' || key === 'closed' ? '—' : rulesSummary || 'Required evidence',
    };
  });
}

function runValidation(wf) {
  const fieldErrors = {};
  const messages = [];
  const push = (key, msg) => {
    fieldErrors[key] = fieldErrors[key] || msg;
    if (!messages.includes(msg)) messages.push(msg);
  };

  if (!wf.schemeId) push('schemeId', 'Choose a scheme for this workflow');

  const rules = normalizeEvidenceRules(wf.evidenceRules || {});
  if (!Number.isFinite(Number(rules.minPhotos)) || rules.minPhotos < 1 || rules.minPhotos > 10) {
    push('minPhotos', 'Minimum photos must be between 1 and 10');
  }

  const checklist = Array.isArray(wf.reviewChecklist) ? wf.reviewChecklist.filter((x) => String(x || '').trim()) : [];
  if (!checklist.length) push('reviewChecklist', 'Add at least one review checklist item');

  for (const key of BUILDER_KEYS) {
    const st = findStageByKey(wf, key);
    if (!st) {
      push('stages', `Missing workflow stage: ${key.replace('_', ' ')}`);
      continue;
    }
    if (key !== 'closed') {
      const sla = Number(st.slaHours ?? st.sla);
      if (!Number.isFinite(sla) || sla <= 0 || sla > 720) {
        push(`sla_${key}`, `SLA for ${st.label || key} must be between 1 and 720 hours`);
      }
      if (!st.responsibleRole && !st.role) {
        push(`role_${key}`, `Select a responsible role for ${st.label || key}`);
      }
      if (!st.escalationTarget) {
        push(`escalation_${key}`, `Choose an escalation target for ${st.label || key}`);
      }
    }
  }

  const review = findStageByKey(wf, 'review');
  const correction = findStageByKey(wf, 'correction');
  const verification = findStageByKey(wf, 'verification');

  if (review && review.rejectTo !== 'correction') {
    push('review_reject', 'Reject from Review must go to Correction (cannot skip corrective loop)');
  }
  if (review && review.approveTo !== 'verification') {
    push('review_approve', 'Approve from Review must go to Verification');
  }
  if (correction && correction.approveTo !== 'verification') {
    push('correction_approve', 'Approved correction must go to Verification');
  }
  if (verification && verification.approveTo !== 'closed') {
    push('verification_approve', 'Verified work must go to Closed');
  }
  if (verification && verification.rejectTo !== 'correction') {
    push('verification_reject', 'Rejected verification must return to Correction');
  }

  void messages;
  return { fieldErrors, messages };
}

async function findSchemeOrDefault(db, key) {
  const schemes = await db.getAll('schemes');
  if (!key) return schemes.find((s) => s.isPrimary) || schemes[0] || null;
  const str = String(key);
  const byId = schemes.find((s) => s.id === str);
  if (byId) return byId;
  const compact = str.toLowerCase().replace(/[\s-]/g, '');
  return (
    schemes.find((s) => String(s.code).toLowerCase() === compact) ||
    schemes.find((s) => String(s.name).toLowerCase().replace(/[\s-]/g, '') === compact) ||
    null
  );
}

export const workflowMock = {
  async listSchemes() {
    await mockDelay();
    await requireActor();
    const db = await getDb();
    const schemes = await db.getAll('schemes');
    schemes.sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
    return schemes.map((s) => ({ ...s, label: s.simulated ? `${s.name} (simulated)` : s.name }));
  },

  async getScheme(idOrCode) {
    await mockDelay();
    await requireActor();
    const db = await getDb();
    const scheme = await findSchemeOrDefault(db, idOrCode);
    if (!scheme) throw notFoundError('Scheme not found.');
    const [wfs, tasks] = await Promise.all([
      db.getAll('workflows'),
      db.getAll('tasks'),
    ]);
    const sWfs = wfs.filter((w) => w.schemeId === scheme.id).sort((a, b) => b.version - a.version);
    const sTasks = tasks.filter((t) => t.schemeId === scheme.id);
    return {
      scheme: { ...scheme, label: scheme.simulated ? `${scheme.name} (simulated)` : scheme.name },
      liveWorkflow: publicWorkflow(sWfs.find((w) => w.status === 'published' && w.isActive)),
      workflows: sWfs.map((w) => publicWorkflow(w)),
      taskCount: sTasks.length,
      openTaskCount: sTasks.filter((t) => t.stage !== 'closed').length,
    };
  },

  async updateScheme(idOrCode, patch = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can edit schemes.');
      const db = await getDb();
      const scheme = await findSchemeOrDefault(db, idOrCode);
      if (!scheme) throw notFoundError('Scheme not found.');
      if (patch.description !== undefined) scheme.description = String(patch.description);
      if (patch.isActive !== undefined) scheme.isActive = Boolean(patch.isActive);
      await db.put('schemes', scheme);
      await appendAuditInternal({
        action: 'scheme.updated',
        label: `Scheme ${scheme.name} updated`,
        entityType: 'Scheme',
        entityId: scheme.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { name: scheme.name, isActive: scheme.isActive },
      });
      return scheme;
    });
  },

  async listWorkflows(params = {}) {
    await mockDelay();
    await requireActor();
    const db = await getDb();
    const [wfs, schemes] = await Promise.all([db.getAll('workflows'), db.getAll('schemes')]);
    const schemesById = Object.fromEntries(schemes.map((s) => [s.id, s]));
    let list = wfs;
    if (params.schemeId || params.scheme) {
      const scheme = await findSchemeOrDefault(db, params.schemeId || params.scheme);
      if (scheme) list = list.filter((w) => w.schemeId === scheme.id);
    }
    list = [...list].sort((a, b) => b.version - a.version || a.name.localeCompare(b.name));
    return list.map((w) => publicWorkflow(w, schemesById));
  },

  async listLiveWorkflows() {
    await mockDelay();
    await requireActor();
    const db = await getDb();
    const [wfs, schemes] = await Promise.all([db.getAll('workflows'), db.getAll('schemes')]);
    const schemesById = Object.fromEntries(schemes.map((s) => [s.id, s]));
    return wfs
      .filter((w) => w.status === 'published' && w.isActive)
      .map((w) => publicWorkflow(w, schemesById));
  },

  async getBuilderState(params = {}) {
    await mockDelay();
    await requireActor();
    const db = await getDb();
    const schemeKey = typeof params === 'string' ? params : params.schemeId || params.scheme;
    const scheme = await findSchemeOrDefault(db, schemeKey);
    if (!scheme) throw notFoundError('Scheme not found for workflow builder.');

    const all = await db.getAll('workflows');
    const forScheme = all.filter((w) => w.schemeId === scheme.id).sort((a, b) => b.version - a.version);
    const published = forScheme.filter((w) => w.status === 'published');
    const live = forScheme.find((w) => w.status === 'published' && w.isActive) || published[0] || null;
    const maxVersion = forScheme.reduce((m, w) => Math.max(m, Number(w.version || 0)), 0);

    let draft = forScheme.find((w) => w.status === 'draft') || null;
    const targetDraftId = typeof params === 'object' ? params.draftId : null;
    if (targetDraftId) {
      draft = forScheme.find((w) => w.id === targetDraftId) || draft;
    }
    if (!draft) {
      draft = {
        ...deepClone(live || {}),
        id: null,
        version: maxVersion + 1,
        status: 'draft',
        isActive: false,
        publishedAt: null,
        schemeId: scheme.id,
        schemeCode: scheme.code,
      };
    }
    const schemesById = { [scheme.id]: scheme };
    const liveVersion = live?.version || 0;
    return {
      scheme: { ...scheme },
      schemeId: scheme.id,
      schemeName: scheme.name,
      workflow: publicWorkflow(draft, schemesById),
      liveWorkflow: publicWorkflow(live, schemesById),
      liveVersion,
      nextVersion: draft.version || liveVersion + 1,
      hasDraft: draft.status === 'draft',
      stages: deepClone(draft.stages || []),
      publishedVersions: published.map((w) => publicWorkflow(w, schemesById)),
    };
  },

  async createWorkflowDraft(data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can create or edit workflows.');
      const db = await getDb();
      const scheme = await findSchemeOrDefault(db, data.schemeId || data.scheme);
      if (!scheme) throw notFoundError('Scheme not found.');
      const all = await db.getAll('workflows');
      const forScheme = all.filter((w) => w.schemeId === scheme.id);
      const maxVersion = forScheme.reduce((m, w) => Math.max(m, Number(w.version || 0)), 0);
      const live = forScheme.find((w) => w.status === 'published' && w.isActive);
      const rules = normalizeEvidenceRulesForInput(data);
      const wf = {
        id: uid('wf'),
        schemeId: scheme.id,
        schemeCode: scheme.code,
        name: String(data.name || live?.name || 'Village road'),
        version: maxVersion + 1,
        status: 'draft',
        isActive: false,
        evidenceRules: rules,
        reviewChecklist: Array.isArray(data.reviewChecklist) && data.reviewChecklist.length
          ? data.reviewChecklist.map((x) => String(x))
          : live?.reviewChecklist
            ? [...live.reviewChecklist]
            : ['Photos are clear', 'Work is complete', 'Site is clean'],
        stages: normalizeStagesFromInput(
          { ...live, evidenceRules: rules },
          data.stages || live?.stages
        ),
        createdAt: nowIso(),
        updatedAt: nowIso(),
        publishedAt: null,
      };
      await db.put('workflows', wf);
      await appendAuditInternal({
        action: 'workflow.draft_created',
        label: `Workflow draft v${wf.version} created`,
        entityType: 'Workflow',
        entityId: wf.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { schemeId: scheme.id, schemeCode: scheme.code, version: wf.version },
      });
      return publicWorkflow(wf, { [scheme.id]: scheme });
    }).then((wf) => {
      emitDataChange('workflow-draft-created');
      return wf;
    });
  },

  async saveWorkflowDraft(data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can save workflow drafts.');
      const db = await getDb();

      const targetId = data.id || data.draftId;
      let wf = targetId ? await db.get('workflows', targetId) : null;

      if (wf && wf.status === 'published') {
        throw conflictError(
          `Published version v${wf.version} is immutable. Save changes as a new draft version.`,
          'WORKFLOW_IMMUTABLE'
        );
      }

      const scheme = await findSchemeOrDefault(db, data.schemeId || wf?.schemeId);
      if (!scheme) throw notFoundError('Scheme not found.');

      const existingForScheme = (await db.getAll('workflows')).filter((w) => w.schemeId === scheme.id);
      const maxVersion = existingForScheme.reduce((m, w) => Math.max(m, Number(w.version || 0)), 0);

      if (!wf) {
        // Never overwrite a live published version when an id wasn't given.
        const draft = existingForScheme.find((w) => w.status === 'draft');
        if (draft && !data.forceNew) wf = draft;
        else wf = null;
      }

      const prev = wf || {};
      const rules = data.evidenceRules || data.minPhotos !== undefined
        ? normalizeEvidenceRulesForInput({
            evidenceRules: {
              minPhotos: data.evidenceRules?.minPhotos ?? data.minPhotos ?? prev.evidenceRules?.minPhotos ?? 2,
              requireLocation: data.evidenceRules?.requireLocation ?? data.requireLocation ?? prev.evidenceRules?.requireLocation ?? true,
              requireRemark: data.evidenceRules?.requireRemark ?? data.requireRemark ?? prev.evidenceRules?.requireRemark ?? true,
            },
          })
        : normalizeEvidenceRules(prev.evidenceRules || {});

      const stagesInput = data.stages || prev.stages;
      const baseWf = { ...prev, schemeId: scheme.id, evidenceRules: rules };
      const stages = normalizeStagesFromInput(baseWf, stagesInput);

      // Preserve exact validation failure info (e.g. slaHours = 0 should not be silently fixed)
      if (Array.isArray(stagesInput)) {
        for (const incoming of stagesInput) {
          const mapped = stages.find((s) => s.key === incoming.key);
          if (!mapped) continue;
          if (incoming.slaHours !== undefined && mapped.key !== 'closed') {
            const raw = Number(incoming.slaHours);
            mapped.slaHours = Number.isFinite(raw) ? raw : incoming.slaHours;
            mapped.slaLabel = `${incoming.slaHours} h`;
          }
          if (incoming.approveTo !== undefined && !['assigned', 'in_progress', 'submitted'].includes(mapped.key)) {
            mapped.approveTo = incoming.approveTo;
          }
          if (incoming.rejectTo !== undefined && mapped.key !== 'closed') {
            mapped.rejectTo = incoming.rejectTo;
          }
        }
      }

      const record = {
        id: prev.id || uid('wf'),
        schemeId: scheme.id,
        schemeCode: scheme.code,
        name: String(data.name || prev.name || 'Village road'),
        version: Number(prev.version || maxVersion + 1),
        status: 'draft',
        isActive: false,
        evidenceRules: rules,
        reviewChecklist:
          data.reviewChecklist !== undefined
            ? (Array.isArray(data.reviewChecklist) ? data.reviewChecklist : []).map((x) => String(x))
            : Array.isArray(prev.reviewChecklist)
              ? [...prev.reviewChecklist]
              : [],
        stages,
        createdAt: prev.createdAt || nowIso(),
        updatedAt: nowIso(),
        publishedAt: null,
      };

      await db.put('workflows', record);
      await appendAuditInternal({
        action: 'workflow.draft_saved',
        label: `Draft v${record.version} saved`,
        entityType: 'Workflow',
        entityId: record.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { version: record.version, schemeId: scheme.id },
      });
      return publicWorkflow(record);
    }).then((wf) => {
      emitDataChange('workflow-draft-saved');
      return wf;
    });
  },

  async validateWorkflow(input = {}) {
    await mockDelay();
    await requireActor();
    const wf =
      typeof input === 'string'
        ? await (await getDb()).get('workflows', input)
        : input.stages || input.evidenceRules
          ? input
          : await (await getDb()).get('workflows', input.id);

    if (!wf) throw notFoundError('Workflow draft not found.');

    const rules = normalizeEvidenceRules(wf.evidenceRules || {});
    const normalized = { ...wf, evidenceRules: rules };
    const { fieldErrors } = runValidation(normalized);
    const messages = Object.values(fieldErrors);

    const reviewSla = findStageByKey(normalized, 'review')?.slaHours ?? 48;
    const correctionSla = findStageByKey(normalized, 'correction')?.slaHours ?? 72;
    const fieldSla = findStageByKey(normalized, 'in_progress')?.slaHours ?? 120;

    const summary = {
      evidenceSummary: evidenceSummaryText(rules),
      minPhotos: rules.minPhotos,
      requireLocation: rules.requireLocation,
      requireRemark: rules.requireRemark,
      fieldSlaHours: fieldSla,
      reviewSlaHours: reviewSla,
      correctionSlaHours: correctionSla,
      checklistCount: (wf.reviewChecklist || []).length,
      pathsValid: Object.keys(fieldErrors).filter((k) => k.includes('review') || k.includes('verification') || k.includes('correction')).length === 0,
    };

    return {
      valid: messages.length === 0,
      errors: messages,
      fieldErrors,
      messages,
      summary: {
        ...summary,
        summaryText: summary.evidenceSummary,
      },
    };
  },

  async publishWorkflow(input = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can publish workflows.');
      const db = await getDb();

      let candidate = null;
      if (input && typeof input === 'object' && (input.stages || input.evidenceRules)) {
        candidate = input;
      } else {
        const id = typeof input === 'string' ? input : input?.id;
        if (id) candidate = await db.get('workflows', id);
      }

      const scheme = await findSchemeOrDefault(db, candidate?.schemeId || input.schemeId);
      if (!scheme) throw notFoundError('Scheme not found.');

      const all = await db.getAll('workflows');
      const forScheme = all.filter((w) => w.schemeId === scheme.id);
      const maxVersion = forScheme.reduce((m, w) => Math.max(m, Number(w.version || 0)), 0);

      // If candidate is a published live workflow, clone into next version rather than mutating.
      const existingStored = candidate?.id ? await db.get('workflows', candidate.id) : null;
      const useStoredAsBase = existingStored && existingStored.status === 'draft' && (!input.stages || existingStored.updatedAt >= (input.updatedAt || '')) ? existingStored : null;

      const rules = candidate?.evidenceRules
        ? normalizeEvidenceRules(candidate.evidenceRules)
        : normalizeEvidenceRules(candidate?.minPhotos !== undefined ? candidate : {});

      const stages = normalizeStagesFromInput(
        { ...(useStoredAsBase || candidate || {}), evidenceRules: rules },
        candidate?.stages || useStoredAsBase?.stages
      );

      const normalizedCandidate = {
        schemeId: scheme.id,
        evidenceRules: rules,
        reviewChecklist:
          candidate?.reviewChecklist !== undefined
            ? candidate.reviewChecklist
            : useStoredAsBase?.reviewChecklist || [],
        stages,
      };
      const { fieldErrors } = runValidation(normalizedCandidate);
      if (Object.keys(fieldErrors).length) {
        const messages = Object.values(fieldErrors);
        throw new ApiError({
          status: 422,
          code: 'VALIDATION_FAILED',
          message: `Workflow cannot be published: ${messages[0]}`,
          fieldErrors,
          details: { errors: messages, validation: fieldErrors },
        });
      }

      const newVersion = Math.max(maxVersion + 1, Number(useStoredAsBase?.version || 0) || 0);
      // Keep sequential version numbers: if saving existing draft with unique version keep it, else max+1.
      const live = forScheme.find((w) => w.status === 'published' && w.isActive);
      const assignedVersion =
        useStoredAsBase?.version && !forScheme.some((w) => w.status === 'published' && w.version === useStoredAsBase.version)
          ? useStoredAsBase.version
          : maxVersion + 1;
      void newVersion;

      // Deactivate older published versions (they stay immutable records).
      for (const old of forScheme) {
        if (old.status === 'published' && old.isActive) {
          old.isActive = false;
          old.isLive = false;
          await db.put('workflows', old);
        }
      }

      // Remove other drafts for this scheme that were superseded? Keep them except the one being published.
      const record = {
        id: uid('wfv'),
        schemeId: scheme.id,
        schemeCode: scheme.code,
        name: String(candidate?.name || useStoredAsBase?.name || live?.name || 'Village road'),
        version: assignedVersion,
        status: 'published',
        isActive: true,
        isLive: true,
        evidenceRules: rules,
        reviewChecklist: normalizedCandidate.reviewChecklist.map((x) => String(x)),
        stages: normalizedCandidate.stages,
        createdAt: useStoredAsBase?.createdAt || nowIso(),
        publishedAt: nowIso(),
        publishedById: actor.id,
        publishedByName: actor.name,
      };
      await db.put('workflows', record);

      // Remove the draft row if present so next visit starts a fresh Draft v(version+1).
      const draftIds = new Set();
      if (useStoredAsBase?.id) draftIds.add(useStoredAsBase.id);
      if (input.id && input.id !== record.id) {
        const maybeDraft = await db.get('workflows', input.id);
        if (maybeDraft?.status === 'draft') draftIds.add(maybeDraft.id);
      }
      for (const did of draftIds) {
        await db.delete('workflows', did);
      }

      await appendAuditInternal({
        action: 'workflow.published',
        label: `Workflow v${record.version} published`,
        entityType: 'Workflow',
        entityId: record.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          workflowId: record.id,
          schemeId: scheme.id,
          schemeCode: scheme.code,
          version: record.version,
          evidenceRules: rules,
        },
      });

      // Running tasks keep pinned workflowSnapshot — do NOT touch tasks here.
      return publicWorkflow(record, { [scheme.id]: scheme });
    }).then(async (wf) => {
      emitDataChange('workflow-published');
      return wf;
    });
  },
};

export function resolvePublishedWorkflowForTask(workflows, schemeId, workflowId) {
  const forScheme = workflows.filter((w) => w.schemeId === schemeId);
  if (workflowId) {
    const picked = forScheme.find((w) => w.id === workflowId || String(w.version) === String(workflowId));
    if (!picked) throw validationError('Selected workflow was not found for this scheme.', { workflowId: 'Workflow not found' });
    if (picked.status !== 'published') {
      throw validationError('Only a published workflow version can be assigned to new tasks.', {
        workflowId: 'Select a published workflow version (drafts cannot be assigned)',
      });
    }
    return picked;
  }
  const live = forScheme.find((w) => w.status === 'published' && w.isActive);
  if (!live) throw validationError('No published workflow is live for this scheme.', { workflowId: 'Publish a workflow first' });
  return live;
}

export { cleanTimeLimitHours };
