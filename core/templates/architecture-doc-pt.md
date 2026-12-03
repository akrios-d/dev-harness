# Arquitetura da Solução – <Sistema>

> Estrutura genérica. Só títulos e orientações; todo o conteúdo vem do nosso projeto (contratos, código, respostas do utilizador).
> Facto desconhecido: `ASSUMPTION:`. Secção não aplicável: "n/a" + razão. Diagramas em Mermaid.

## 1. Tipificação do documento
Classificação, tipo de documento, projeto, equipa.

## 2. Controlo de versões
| Versão | Data | Autor | Responsável | Aprovador | Alterações |
| --- | --- | --- | --- | --- | --- |

## 3. Contexto e enquadramento
Problema, situação atual, restrições.

## 4. Visão geral
Solução, intervenientes, objetivos.

## 5. Requisitos
### 5.1 Funcionais
Referência aos requisitos / US em `contracts/`.
### 5.2 Não funcionais
| Qualidade | Alvo | Como se verifica |
| --- | --- | --- |
### 5.3 Legais e regulamentares
### 5.4 Técnicos
Gerais, frontend, backend e integração.
### 5.5 Dependências críticas
| Sistema | Protocolo / formato | Criticidade |
| --- | --- | --- |
### 5.6 Segurança
### 5.7 Observabilidade

## 6. Arquitetura da solução
### 6.1 Integração e conectividade
```mermaid
flowchart LR
  FE[Frontend] -->|HTTPS| BE[Backend]
  BE --> DB[(Base de dados)]
```
### 6.2 Topologia
### 6.3 Fluxos de integração
```mermaid
sequenceDiagram
  participant FE
  participant BE
  FE->>BE: pedido
  BE-->>FE: resposta
```
### 6.4 Descrição dos elementos
### 6.5 Deployment e ambientes
### 6.6 Padrões de desenho
### 6.7 CI/CD
### 6.8 Stack tecnológica
| Camada | Tecnologia | Versão |
| --- | --- | --- |

## 7. Princípios de arquitetura
### 7.1 Escalabilidade
### 7.2 Resiliência
### 7.3 Segurança
Riscos principais mapeados (ex.: OWASP Top 10) e perfis × ações.

## 8. Decisões, riscos e questões em aberto
Links para ADRs; tabela de riscos, assunções e questões.
