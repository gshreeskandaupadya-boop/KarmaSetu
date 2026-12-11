# KarmaSetu architecture diagrams

## System context

```mermaid
flowchart LR
  Officer[Officer browser] --> UI[React 18 / Vite UI]
  Supervisor[Supervisor browser] --> UI
  Worker[Worker browser]
  Worker --> UI
  Admin[Administrator browser] --> UI
  UI -->|relative /api requests, Bearer session| API[Express modular API]
  UI -->|offline local cache / queued evidence| IDB[(IndexedDB on device)]
  API --> DB[(MongoDB / Mongoose)]
  API --> FS[Private local evidence storage]
  API --> Audit[SHA-256 append-only audit collection]
  API -. references only; no asserted live integration .-> External[NMMS / e-Shram / scheme MIS]
```

## Backend layering

```mermaid
flowchart TD
  Route[Routes] --> Auth[Authentication & live session]
  Auth --> Role[Role + scheme + jurisdiction scope]
  Role --> Validate[Server-side validation]
  Validate --> Controller[Thin module controller]
  Controller --> Service[Workflow / Audit / Report / Notification services]
  Service --> Model[Mongoose schemas & indexes]
  Model --> Mongo[(MongoDB)]
```

## Entity relationships (simplified)

```mermaid
erDiagram
  USER ||--o{ TASK : assigned_to
  USER ||--o{ TASK : assigned_by
  SCHEME ||--o{ WORKFLOW_DEFINITION : versions
  SCHEME ||--o{ TASK : scopes
  WORKFLOW_DEFINITION ||--o{ TASK : pinned_version
  TASK ||--o{ EVIDENCE : receives
  TASK ||--o{ TASK_COMMENT : discussed
  TASK ||--o{ ISSUE : may_raise
  ISSUE ||--o{ CORRECTIVE_ACTION : resolved_by
  ISSUE ||--o{ EVIDENCE : corrective_evidence
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ SESSION : owns
  USER ||--o{ AUDIT_LOG : acts
  USER {
    ObjectId id PK
    string name
    string email UK
    string passwordHash
    string role
    boolean isActive
    object jurisdiction
  }
  SCHEME {
    ObjectId id PK
    string code UK
    string name
  }
  WORKFLOW_DEFINITION {
    ObjectId id PK
    ObjectId scheme FK
    number version
    array stages
    array transitions
    array issueTransitions
    boolean isActive
  }
  TASK {
    ObjectId id PK
    ObjectId scheme FK
    ObjectId assignedTo FK
    ObjectId workflow FK
    number workflowVersion
    string status
  }
  EVIDENCE {
    ObjectId id PK
    ObjectId task FK
    string purpose
    string storageKey
    string status
    number lat
    number lng
  }
  ISSUE {
    ObjectId id PK
    ObjectId task FK
    ObjectId workflow FK
    number workflowVersion
    string referenceNumber
    string status
  }
  CORRECTIVE_ACTION {
    ObjectId id PK
    ObjectId issue FK
    ObjectId assignedTo FK
    ObjectId evidence FK
    string status
  }
  AUDIT_LOG {
    number sequence UK
    ObjectId actor FK
    string previousHash
    string hash
  }
```

## Use case diagram

```mermaid
flowchart LR
  O[Officer] --> Create[Create/assign task]
  O --> Review[Review evidence]
  O --> Issue[Register/escalate issue]
  O --> Verify[Verify corrective action]
  S[Supervisor] --> Start[Start assigned task]
  S --> Capture[Capture and submit evidence]
  S --> Comment[Clarify / comment]
  W[Worker] --> WorkerTask[View assigned work]
  W --> Capture
  W --> ReportIssue[Report issue]
  A[Admin] --> UserAdmin[Manage users and access]
  A --> WorkflowAdmin[Version workflow config]
  A --> AuditView[Verify audit chain]
  All[Authenticated users] --> Notifications[Read own notifications]
  All --> Reports[Download scoped task/issue reports]
```

## Complete operational sequence (target)

```mermaid
sequenceDiagram
  actor Officer
  actor Worker
  participant UI as React UI
  participant API as Express API
  participant DB as MongoDB
  participant Audit as Audit chain
  Officer->>UI: Create task
  UI->>API: POST /tasks
  API->>DB: Validate scope, active workflow, assignee
  API->>DB: Store task with workflow version pin
  API->>Audit: Append task.create
  API-->>UI: Assignment + notification
  Worker->>UI: Start work and submit capture
  UI->>API: PATCH status / POST evidence
  API->>DB: Validate task, file signature, evidence rules
  API->>Audit: Append task/evidence events
  Officer->>UI: Approve or reject evidence
  UI->>API: POST evidence decision
  API->>DB: Resolve configured workflow transition
  API->>Audit: Append decision
  API-->>UI: Validated or issue created
  Officer->>UI: Assign corrective action / escalate
  UI->>API: POST issue lifecycle endpoint
  API->>DB: Enforce pinned issue transitions + scope
  API->>Audit: Append lifecycle event
  Worker->>UI: Attach corrective evidence and submit
  Officer->>UI: Verify or request rework
  API->>DB: Close only for authorized verified decision
  API->>Audit: Append closure event
```

## Offline evidence activity

```mermaid
flowchart TD
  Online{Network available?} -->|yes| ServerSubmit[Submit directly to API]
  Online -->|no| Validate[Validate capture locally]
  Validate --> IndexedDB[Store evidence blob + task metadata in IndexedDB]
  IndexedDB --> Label[UI says locally queued / not server accepted]
  Label --> Reconnect[Network returns]
  Reconnect --> ScopeCheck[API checks server evidence for duplicate]
  ScopeCheck -->|none| Upload[Upload once; retry on transient failure]
  ScopeCheck -->|already accepted| Reconcile[Remove local duplicate]
  Upload -->|accepted| Remove[Remove from local queue]
  Upload -->|conflict/permanent error| Keep[Keep visible with retry/error state]
```
