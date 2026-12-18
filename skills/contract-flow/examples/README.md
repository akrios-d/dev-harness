# Contract Flow — Backend Examples

Backend interface examples supporting Contract Flow across Java, C#, and TypeScript.
Contract Flow is a harness convention, not a replacement architecture; see `../README.md`.

Each example uses the same fictional domain: **an e-commerce order processing system**
that receives orders from external sources and persists them.

---

## The Problem (always the same)

You build a system that:
1. Receives data from an external source (webhook, queue, file, polling)
2. Validates and processes it
3. Persists it somewhere
4. Notifies downstream systems

Six months later: the external source changes protocol. Or you swap the database.
Or you add a second notification channel.

**Without an explicit boundary contract:** changes can spread into callers.
**With an explicit boundary contract:** a conforming adapter can be replaced without changing the use case.

---

## Examples

- [`java/`](./java/) — Spring Boot + JPA + RabbitMQ
- [`csharp/`](./csharp/) — ASP.NET Core + EF Core + Azure Service Bus
- [`typescript/`](./typescript/) — Node.js + Prisma + SQS

---

## The Backend Contract Flow

```
┌─────────────────────────────────────────────────┐
│  INBOUND ADAPTER                                │
│  (polling, webhook, queue consumer, REST)        │
└──────────────────┬──────────────────────────────┘
                   │  IXxxProcessor (interface)
                   ▼
┌─────────────────────────────────────────────────┐
│  DOMAIN / USE CASE                              │
│  No framework imports. No DB imports.            │
│  Pure business logic. Testable with mocks.       │
└───────────┬─────────────────────────────────────┘
            │ IXxxRepository    │ IXxxPublisher
            ▼                   ▼
┌──────────────────┐  ┌─────────────────────────┐
│  INFRASTRUCTURE  │  │  OUTBOUND ADAPTER       │
│  JPA/EF/Prisma   │  │  RabbitMQ/SQS/HTTP      │
└──────────────────┘  └─────────────────────────┘
```

Every arrow is an **interface**. The domain depends on nothing concrete.
