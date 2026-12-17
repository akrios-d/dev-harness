## ADDED Requirements

### Requirement: Read an example
The system SHALL return an example by its id.

#### Scenario: Existing id
- **WHEN** a client fetches an existing id
- **THEN** the system returns 200 with id and name

#### Scenario: Unknown id
- **WHEN** a client fetches an unknown id
- **THEN** the system returns 404
