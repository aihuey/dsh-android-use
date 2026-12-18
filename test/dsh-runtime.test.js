import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

// Opt-in integration test against an installed DSH 0.3 tool registry. The
// packaged desktop app keeps these modules inside app.asar, so run this file
// with an ASAR-aware Node runtime when pointing at the desktop installation.
test('registers 12 independent tools with the real DSH 0.3 ToolsService', { skip: !process.env.DSH_TEST_RUNTIME_ROOT }, async () => {
  const root = path.resolve(process.env.DSH_TEST_RUNTIME_ROOT);
  const moduleUrl = relative => pathToFileURL(path.join(root, relative)).href;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '@deepseek-ai/schemastery') return { url: moduleUrl('schemastery/lib/index.mjs'), shortCircuit: true };
      return next(specifier, context);
    },
  });

  try {
    const { Context } = await import(moduleUrl('cordis/lib/index.js'));
    const { ToolsService, assertObjectJsonSchema, assertSupportedJsonSchema } = await import(moduleUrl('dsh-tools/lib/index.js'));
    const { NativeToolRegistry } = await import(moduleUrl('dsh-tools/lib/pipeline.js'));
    const plugin = await import('../lib/index.js');

    const ctx = new Context();
    let projections = 0;
    ctx.systemPrompt = { tools(factory) { projections++; assert.equal(typeof factory, 'function'); return () => {}; } };
    ctx.approval = { request: async () => 'rejected' };
    ctx.attachments = {};
    ctx.subprocess = {};
    new ToolsService(ctx);
    ctx.tools.setRoot(new NativeToolRegistry('android-use-runtime-smoke'));

    plugin.apply(ctx, plugin.Config({}));
    const tools = ctx.tools.getAll();
    assert.equal(tools.length, 12);
    assert.ok(projections > 0, 'the plugin should contribute a system-prompt projection');
    for (const tool of tools) {
      assert.equal(tool.host, 'independent', `${tool.name} must stay usable under any selected execution host`);
      assert.doesNotThrow(() => assertObjectJsonSchema(tool.parameters), `${tool.name} input schema`);
      assert.doesNotThrow(() => assertSupportedJsonSchema(tool.output.schema), `${tool.name} output schema`);
    }

    const devices = tools.find(tool => tool.name === 'android_devices');
    assert.deepEqual(devices.output.render({}, { devices: [] }), [{ type: 'text', text: '{"devices":[]}' }]);
  } finally {
    hooks.deregister();
  }
});
