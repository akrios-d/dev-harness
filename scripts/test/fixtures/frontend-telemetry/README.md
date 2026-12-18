# Frontend telemetry format fixtures

Generated read-only with the Frontend Autopilot `summaryZip().encode` and
`writeTaskLog` at revision `2404e1dbba2344a2c67093c572775e83a36cad10`.
These fixtures contain a synthetic two-second PASS run (`fixture-run`), with
no tasks and one synthetic Copilot call (30 input, 7 output, 3 cache read,
0 cache write and 0 reasoning tokens). The ZIP independently exercises all
ten supported metric keys. No frontend repository is needed to run the tests.
