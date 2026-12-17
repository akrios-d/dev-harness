# Architecture: Example system

- Status: draft | approved
- Version / date:
- Related: OpenSpec change `<change>`, ADR-NNNN, `openapi/<module>.yaml`

## 1. Context and goals
What problem, who uses it, what is out of scope.

## 2. System context
```mermaid
C4Context
  Person(user, "User")
  System(app, "System")
  Rel(user, app, "Uses")
```

## 3. Containers and modules
| Container / module | Responsibility | Tech | Owner |
| --- | --- | --- | --- |

```mermaid
flowchart LR
  FE[Angular frontend] -->|HTTPS + session cookie| BE[Backend Modulith]
  BE --> DB[(Database)]
```

## 4. Key flows
```mermaid
sequenceDiagram
  participant FE
  participant BE
  FE->>BE: request
  BE-->>FE: response
```

## 5. Data
Main entities, ownership per module, retention.

## 6. Security
Authentication (backend BFF, session cookie), authorisation, sensitive data.

## 7. Cross-cutting
Internationalisation, logging and tracing, error model, versioning of contracts.

## 8. Non-functional requirements
| Quality | Target | How verified |
| --- | --- | --- |

## 9. Decisions
Links to ADRs.

## 10. Risks, assumptions and open questions
| Item | Type (risk / ASSUMPTION / question) | Owner |
| --- | --- | --- |
