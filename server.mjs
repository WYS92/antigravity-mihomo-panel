import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createPanel } from './mihomo.mjs';

const { name, version } = JSON.parse(readFileSync(new URL('./plugin.json', import.meta.url), 'utf8'));
const info = { name, version };
const uri = `ui://mihomo-panel/dashboard-v${version}.html`;
const resource = { uri, name: 'Mihomo 代理管理', mimeType: 'text/html;profile=mcp-app' };
const panel = createPanel();
const tools = [
  {
    name: 'open_panel',
    description: '打开 Mihomo 代理管理面板。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    _meta: {
      ui: { resourceUri: uri },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Mihomo 代理管理' },
          { type: 'global', title: 'Mihomo 代理管理' },
        ],
      },
    },
  },
  {
    name: 'panel_action',
    description: '从面板开关代理、管理订阅、测速和切换节点。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { enum: ['read', 'set_proxy', 'import', 'update', 'use', 'delete', 'test', 'select'] },
        enabled: { type: 'boolean' },
        url: { type: 'string' },
        profile: { type: 'string' },
        group: { type: 'string' },
        node: { type: 'string' },
        progressOnly: { type: 'boolean' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
}

function toolResult(data, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError };
}

async function handle(message) {
  if (!Object.hasOwn(message, 'id')) return;
  const { id, method, params = {} } = message;
  let result;
  switch (method) {
    case 'initialize':
      result = {
        protocolVersion: params.protocolVersion ?? '2025-11-25',
        capabilities: { tools: {}, resources: {} },
        serverInfo: info,
      };
      break;
    case 'ping':
      result = {};
      break;
    case 'tools/list':
      result = { tools };
      break;
    case 'resources/list':
      result = { resources: [resource] };
      break;
    case 'resources/templates/list':
      result = { resourceTemplates: [] };
      break;
    case 'resources/read':
      if (params.uri !== uri) {
        send({ id, error: { code: -32002, message: 'Resource not found' } });
        return;
      }
      result = { contents: [{ ...resource, text: readFileSync(new URL('./panel.html', import.meta.url), 'utf8') }] };
      break;
    case 'tools/call':
      if (params.name === 'open_panel') {
        result = { content: [{ type: 'text', text: 'Mihomo 代理管理' }] };
      } else if (params.name === 'panel_action') {
        try {
          result = toolResult(await panel(params.arguments ?? {}));
        } catch (error) {
          result = toolResult({ error: error.message }, true);
        }
      } else {
        send({ id, error: { code: -32602, message: 'Unknown tool' } });
        return;
      }
      break;
    default:
      send({ id, error: { code: -32601, message: 'Method not found' } });
      return;
  }
  send({ id, result });
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    send({ id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    send({ id: message?.id ?? null, error: { code: -32600, message: 'Invalid request' } });
    return;
  }
  void handle(message).catch(() => {
    send({ id: message.id, error: { code: -32603, message: 'Internal error' } });
  });
});
