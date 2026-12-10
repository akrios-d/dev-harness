# Arquitetura global do processo de modernização

Documento de referência para revisão — 9 de dezembro de 2026. Preserva a arquitetura preparada na conversa de origem e atualiza o estado apenas com verificações desta implementação.

## 1. Objetivo e limites

Organizar a modernização num único harness transversal, configurado por fase. O harness governa passagens de estado, contexto, artefatos, verificações e decisões humanas; frontend e backend são implementações dependentes da mesma modelagem, não processos independentes.

Este documento distingue três situações:

- **Existente:** observado nos arquivos do harness ou da POC, sem implicar validação de execução.
- **Implementado/verificado neste worktree:** código e interfaces exercitados no worktree autorizado; não significa adoção no checkout principal, aprovação de uma US ou conclusão do piloto.
- **Em aberto:** decisão ou capacidade que ainda precisa ser confirmada.

A implementação de E2E não faz parte deste escopo. O fluxo termina com o handoff para QS; esse handoff não declara a modernização integralmente validada.

## 2. Visão global do workflow

```mermaid
flowchart TD
    A["Análise as-is: fatos e rastreabilidade"] --> B["Specs to-be e US: requisitos e lacunas"]
    B --> C["Intake: validação e score ponderado"]
    C --> D{"Prontidão"}
    D -->|Menor que 50| E["Bloquear implementação; retornar ao responsável"]
    D -->|50 até menor que 85| F["Refinamento IA: organizar evidências e perguntas"]
    F --> G["Refinamento humano: resolver e aprovar decisões"]
    G --> C
    D -->|85 ou mais| H["Designer: decomposição e proposta ao backend"]
    H --> I["Modelagem do contrato e arquitetura; apoio do Architect"]
    I --> J{"Aprovação humana do contrato"}
    J -->|Não aprovado| I
    J -->|Aprovado| K["Gerar DTOs Java e cliente TypeScript"]
    K --> L["US Backend"]
    K --> M["US Frontend"]
    L --> N["Verificações e revisão independente"]
    M --> N
    N --> O{"Gates e evidências atuais"}
    O -->|Falha| P["Correção limitada ou escalamento humano"]
    P --> N
    O -->|Aprovados| Q["Aprovação humana e handoff integrado para QS"]
```

O score não substitui bloqueios obrigatórios, aprovação do contrato ou geração dos artefatos. Mudança relevante no contrato reabre modelagem e suspende trabalho dependente até nova aprovação e geração.

## 3. Estrutura do harness

### Visão de contexto inspirada em C4

```mermaid
flowchart LR
    H["Pessoas: responsáveis de negócio, técnicos e aprovadores"]
    S["Fontes: análise as-is, specs e decisões aprovadas"]
    subgraph SYS["Sistema: harness transversal"]
        D["Driver: regras de workflow e dependências"]
        C["Contexto e artefatos por fase"]
        A["Agentes configurados por responsabilidade"]
        V["Scripts e gates de verificação"]
        R["Estado, evidências e relatórios"]
    end
    B["Repositório Backend: OpenAPI, docs e implementação"]
    F["Repositório Frontend: cliente gerado e UI"]
    QS["QS: recepção do handoff"]
    S --> C
    H --> D
    D --> A
    C --> A
    A --> B
    A --> F
    B --> V
    F --> V
    V --> R
    R --> H
    H --> QS
```

É uma visão lógica do processo, não um desenho de infraestrutura implantada. O harness é tooling compartilhado; backend e frontend continuam em repositórios distintos.

**Comum entre fases:** identificação da execução, passagens de estado, fontes e decisões, políticas, aprovações, registros e métricas.

**Configurável por fase:** agentes e instruções, skills, ferramentas disponíveis, contexto de tarefa e verificações pertinentes. A seleção efetiva de modelos e ferramentas por fase permanece por confirmar; não há uma política global de roteamento verificada.

Mecanismos do frontend-autopilot são referências para adaptação no núcleo comum, não um segundo orquestrador concorrente.

## 4. Entradas, saídas, responsabilidades e gates

| Fase | Entrada | Responsabilidade | Saída | Condição de passagem |
|---|---|---|---|---|
| Análise as-is | Material autorizado do legado | Responsável de análise, a confirmar | Fatos recuperados, dependências, regras e lacunas com origem | Evidências identificadas; incertezas explícitas |
| Specs to-be | Resultado as-is e decisões humanas | Responsável de requisitos, a confirmar | US, ACs, regras e decisões vinculadas às fontes | Escopo definido; requisitos não inventados |
| Intake/refinamento | US e fontes pertinentes | IA avalia/organiza; humano decide lacunas | Score detalhado e US refinada | Faixa de prontidão e bloqueios obrigatórios respeitados |
| Design e plano | US apta e arquitetura existente | Designer, com apoio do Architect | Decomposição, proposta de contrato, fluxos e ADRs necessários | Proposta coerente com a US e submetida à aprovação |
| Modelagem e geração | Proposta ao backend | Backend modela; humano aprova | OpenAPI aprovado, DTOs Java e cliente TS gerados | Aprovação e geração vinculadas à mesma revisão |
| Implementação paralela | US filhas e contrato gerado | Backend e frontend, cada qual no seu escopo | Implementação e testes por módulo/tela | Nenhum início antes do pré-requisito contratual |
| Verificação e revisão | Código, testes e evidências | Scripts verificam; revisor independente analisa | Falhas rastreáveis ou evidências aceitas | Verificações pertinentes passam na revisão atual |
| Aprovação e handoff | Resultado integrado e revisado | Humano aprova; responsável de entrega consolida | Relatório, limitações e artefatos para QS | Sem declarar entrega completa de apenas uma componente |

Os responsáveis pessoais, suplentes e autoridade de aprovação devem ser nomeados antes de executar o piloto.

## 5. Contrato e paralelismo

O Designer identifica necessidades e propõe alterações ao backend. O Architect apoia arquitetura, diagramas Mermaid/C4 e ADRs. Nenhum deles deve inventar regras de negócio para completar o desenho.

O backend mantém o OpenAPI escrito à mão como fonte do contrato e a documentação funcional/arquitetural. Após aprovação humana, Maven gera DTOs Java e o cliente TypeScript consumido pelo frontend.

As US de implementação backend/frontend iniciam somente após essa etapa. Podem então avançar em paralelo, usando a mesma revisão aprovada. Mocks do frontend devem conformar ao contrato e não comprovam integração real.

Regras de negócio, limites, fórmulas e decisões de validação pertencem ao backend. Ausência de dados necessários no contrato retorna à modelagem; não autoriza fallback de negócio no frontend.

**Implementado/verificado neste worktree:** o driver exige aprovação humana vinculada ao hash atual do OpenAPI e evidências separadas dos DTOs Java e cliente TypeScript gerados da mesma revisão. Status verde ou número de versão sozinho não libera implementação dependente.

## 6. Prontidão ponderada da US

Rubrica inicial implementada com os pesos propostos na conversa; pesos ainda não calibrados por resultados do piloto.

| Critério | Peso |
|---|---:|
| ACs claros e testáveis | 25% |
| Regras de negócio e validações | 20% |
| Contrato, dados e integrações | 20% |
| Objetivo e escopo | 15% |
| Erros, estados e fluxos alternativos | 10% |
| Dependências e requisitos não funcionais aplicáveis | 10% |

Cada critério usa checklist com notas 0 (ausente/contraditório), 0,5 (parcial) e 1 (completo com evidência). Sua contribuição é o peso multiplicado pela média dos itens aplicáveis. A soma produz um score de 0 a 100; os limites são comparados antes do arredondamento de apresentação.

- **Menor que 50:** não implementar.
- **50 até menor que 85:** refinar primeiro com IA, depois com humano; reavaliar a US.
- **85 ou mais:** avançar se os demais pré-requisitos estiverem satisfeitos.

N/A exige justificativa, revisor e evidência da decisão vinculada à US atual. Um critério inteiramente não aplicável contribui zero, nunca pontos automáticos. Contradições críticas, requisitos obrigatórios não verificados e aprovações ausentes continuam bloqueando independentemente da média.

Toda avaliação deve indicar fonte, lacuna e contribuição. Conhecimento genérico do modelo não substitui evidência da US. Propostas da IA não são requisitos aprovados. O cálculo determinístico não comprova a correção semântica de uma avaliação.

## 7. Contexto, estado e rastreabilidade

**Existente:** run-record por US/repositório, referência de versão do contrato e registros de evidências/aprovações.

**Implementado/verificado neste worktree:** contexto preparado por tarefa com referências aprovadas e hashes, conferência de arquivos reais antes do avanço e vínculo das evidências ao conteúdo/revisão validado. Mudanças invalidam as evidências afetadas, sem apagar o histórico ou invalidar indiscriminadamente verificações não relacionadas. O manifesto privado não copia o conteúdo das fontes.

**Proposta a confirmar:** um identificador global da migração relacionando execução, US principal, US filhas, contrato, implementações, testes e reports dos dois repositórios. O formato e a persistência desse vínculo ainda não foram verificados.

A cadeia desejada é **origem → requisito/AC → decisão → contrato → implementação → teste/evidência**. Não há comprovação de rastreabilidade individual de cada linha gerada; não apresentá-la como capacidade existente.

## 8. Autonomia, correção e arbitragem

Os agentes organizam informações, propõem alterações e implementam no escopo autorizado. Scripts decidem verificações mecânicas. Humanos resolvem ambiguidades de negócio, aprovam modelagem e entrega, e autorizam operações de publicação quando necessárias.

A política existente não autoriza commits, push ou merge autônomos. Revisor deve trabalhar em contexto distinto do autor; revisão por IA não substitui aprovação humana.

**Implementado/verificado neste worktree:** ciclos limitados por `MAX_CORRECTION_ATTEMPTS`, preservação das falhas abertas e escalamento humano no esgotamento. O guard captura estado Git e conteúdo, inclusive arquivos untracked e repositórios sem commit; mudanças inesperadas pausam sem reverter arquivos. A calibração de tentativas por tipo de falha/fase permanece em aberto.

**Arbitragem em aberto:** nomear a autoridade para divergências entre Designer/backend/frontend e entre autor/revisor. A decisão deve registrar alternativas, evidências, impacto e responsável. Agentes não devem resolver divergências alterando unilateralmente a fonte aprovada.

## 9. Observabilidade e métricas do processo

A observabilidade da aplicação já prevista no harness é distinta da medição do trabalho da IA.

**Implementado/verificado neste worktree:** diário privado por execução/US/etapa, duração, agentes, decisões, gates, ciclos e intervenções; importação OTEL e de eventos normalizados reportados pela plataforma; relatório vinculado ao run-record. Os comandos são invocados explicitamente pelo chamador, não por hooks automáticos de sessão Copilot. Dados ausentes são indisponíveis, nunca zero. A atribuição temporal ambígua fica sem associação; AIU não é moeda.

| Dimensão | Medida proposta | Interpretação |
|---|---|---|
| Execução | Tempo decorrido por fase, esperas e tentativas | Separar execução ativa de espera quando houver dados |
| Custo | Tokens de entrada/saída/cache e custo informado | Estimativa monetária só com tarifa, unidade e data explícitas |
| Retrabalho | Correções por gate, causa e tempo de correção | Distinguir defeito técnico de mudança de requisito |
| Qualidade | Falhas por gate e defeitos encontrados após revisão | Contagens não equivalem a gravidade nem a segurança |
| Intervenção humana | Decisões e tempo de revisão/refinamento | Medir o esforço necessário para manter controle |
| Produtividade | US aceitas por período e esforço total | Comparar trabalhos de escopo semelhante; linhas de código não são produtividade |
| Scorer | Lacunas/retrabalho posteriores por faixa de score inicial | Calibrar se o score realmente prediz prontidão |

Os indicadores de produtividade, espera ativa, gravidade e calibração continuam propostas para o piloto, não resultados medidos. A atribuição de consumo em tarefas paralelas deve manter incertezas explícitas. Logs precisam de armazenamento adequado e sanitização; transcrições integrais não são necessárias para medir o processo.

## 10. Critérios para demonstrar o piloto

1. Executar uma US com fontes e decisões identificadas, score e passagem explícita pela modelagem.
2. Confirmar que ambas as implementações aguardam contrato aprovado e artefatos gerados.
3. Demonstrar backend/frontend em paralelo na mesma revisão do contrato.
4. Produzir evidências de verificações e revisão, logs e relatório consolidado.
5. Exercitar bloqueios: evidência ausente/desatualizada, mudança fora do escopo, contrato alterado e tentativas esgotadas.
6. Entregar a QS o resultado integrado com limitações explícitas, sem simular conclusão de E2E.

Não basta preencher status verdes: o piloto deve demonstrar que o driver recusa avanço indevido.

## 11. Base documental e pendências

Fontes do documento de origem: `harness/POLICY.md`, `core/briefs/architect.md`, `skills/architecture-doc/SKILL.md`, `core/templates/run-record.json`, `scripts/lib/driver.mjs`, `scripts/lib/intake.mjs`, `docs/PILOT.md`; README, histórias e estrutura dos repositórios da POC; e mecanismos de referência do `frontend-autopilot`, incluindo `next.mjs`, `facts.mjs`, `driver/fix.mjs`, `context.mjs`, `proofs.mjs` e `task-log.mjs`.

A atualização de implementação é sustentada por `npm test` neste worktree: 103 testes passando, incluindo cenários negativos de evidências ausentes/desatualizadas, fontes não vinculadas/propostas, alteração fora do escopo, contrato/geração e tentativas esgotadas. Os consumidores POC exercitaram os CLIs com as US ainda propostas: nenhum bloqueio foi convertido em aprovação. Foram importadas amostras reais de consumo em janelas fechadas; não constituem o custo total da implementação. Isso não equivale à execução do piloto completo acima.

Interfaces e limites operacionais: [`governed-workflow.md`](governed-workflow.md) e [`execution-telemetry.md`](execution-telemetry.md).

Antes de tratar o processo completo como operacional, confirmar:

- Adoção da implementação compartilhada no checkout/fluxo principal e execução de um piloto aprovado.
- Responsáveis, arbitragem e calibração dos limites de retry.
- Política de modelos/ferramentas e identificação global da migração.
- Calibração semântica dos checklists e pesos do scorer.
- Consolidação de reports e evidências dos dois consumidores.
- Calibração das métricas com execuções reais.
