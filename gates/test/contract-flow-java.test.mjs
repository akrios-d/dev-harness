import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkJavaContractFlow } from '../contract-flow-java.mjs';

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'contract-flow-java-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, 'src/main/java', `${path}.java`);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

const good = {
  Application: 'package demo; @SpringBootApplication public class Application {}',
  IOrders: 'package demo.orders; public interface IOrders { void load(); }',
  IStore: 'package demo.orders.application.port; public interface IStore { void save(); }',
  LoadUseCase: 'package demo.orders.application; import demo.orders.IOrders; public class LoadUseCase implements IOrders {}',
  OrderController: 'package demo.orders.web; import demo.orders.IOrders; @RestController class OrderController { private final IOrders orders; }',
  StoreAdapter: 'package demo.orders.infrastructure; import demo.orders.application.port.IStore; class StoreAdapter implements IStore {}',
  Order: 'package demo.orders.domain; public record Order(String id) {}',
};

test('Java Contract Flow accepts module-root inbound API, pure use case and port-backed adapter', (t) => {
  const result = checkJavaContractFlow(project(t, good));
  assert.equal(result.name, 'contract-flow-java');
  assert.equal(result.ok, true);
});

test('rejects concrete inbound service and an adapter without its outbound port', (t) => {
  const r = checkJavaContractFlow(project(t, { ...good,
    OrderController: good.OrderController.replace('IOrders orders', 'OrderService orders'),
    StoreAdapter: good.StoreAdapter.replace('implements IStore', ''),
  }));
  assert.match(r.findings.join('\n'), /inbound adapter/);
  assert.match(r.findings.join('\n'), /outbound port/);
});

test('rejects framework and infrastructure imports in use cases/domain, not comments or adapter imports', (t) => {
  const r = checkJavaContractFlow(project(t, { ...good,
    LoadUseCase: good.LoadUseCase + '\nimport org.springframework.stereotype.Service;',
    Order: good.Order + '\nimport demo.orders.infrastructure.StoreAdapter;',
    StoreAdapter: good.StoreAdapter + '\nimport org.springframework.stereotype.Repository; // import java.sql.Connection;',
  }));
  assert.equal(r.findings.length, 2);
  assert.match(r.findings.join('\n'), /domain\/use-case\/port/);
});

test('missing use case implementing inbound port fails; configuration-only modules are explicitly N/A', (t) => {
  const { LoadUseCase, ...rest } = good;
  const r = checkJavaContractFlow(project(t, { ...rest, Config: 'package demo.config; @Configuration class Config {}' }));
  assert.match(r.findings.join('\n'), /framework-free use case/);
  assert.deepEqual(r.notApplicable, ['config']);
});

test('Java SE javax imports are not mistaken for framework dependencies', (t) => {
  assert.equal(checkJavaContractFlow(project(t, { ...good,
    Order: good.Order + '\nimport javax.crypto.Cipher;',
  })).ok, true);
});
