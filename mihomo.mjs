import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createHealthStore } from './health-store.mjs';

const run = promisify(execFile);
const testUrl = 'https://cp.cloudflare.com/generate_204';
const testTimeout = 5000;
const nodeKey = (provider, name) => JSON.stringify([provider, name]);
const bridge = fileURLToPath(new URL('./clashctl-bridge.sh', import.meta.url));

class ControllerError extends Error {
  constructor(status) {
    super(status === 401 ? 'Mihomo 控制 API 鉴权失败，请检查 runtime.yaml。' : `Mihomo 控制 API 返回 HTTP ${status}。`);
    this.status = status;
  }
}

function makeController(address, secret, request) {
  let origin;
  try {
    origin = new URL(`http://${address ?? ''}`);
    if (origin.hostname === '0.0.0.0') origin.hostname = '127.0.0.1';
    if (origin.hostname === '[::]') origin.hostname = '[::1]';
    if (!['127.0.0.1', '[::1]', 'localhost'].includes(origin.hostname)
        || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
      throw new Error();
    }
  } catch {
    throw new Error('请在 Mihomo 中配置本机 TCP external-controller，例如 127.0.0.1:9090。');
  }

  return async (path, { method = 'GET', body, timeout = 10000 } = {}) => {
    const headers = {};
    if (secret) headers.Authorization = `Bearer ${secret}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await request(new URL(path, origin), {
        method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new Error('无法连接 Mihomo 控制 API，请检查远程主机上的服务。');
    }
    if (!response.ok) throw new ControllerError(response.status);
    return response.status === 204 ? null : response.json();
  };
}

function latestHealth(proxy) {
  let last;
  for (const source of [proxy, ...Object.values(proxy.extra ?? {})]) {
    for (const entry of source.history ?? []) {
      const at = Date.parse(entry.time);
      if (Number.isFinite(at) && (!last || at > last.at)) {
        last = { at, delay: entry.delay > 0 ? entry.delay : null };
      }
    }
  }
  if (last) return last.delay;
  return proxy.alive === false ? null : undefined;
}

function selectedNode(proxies, group) {
  const visited = new Set();
  let name = group.now;
  while (name && proxies[name]?.now && !visited.has(name)) {
    visited.add(name);
    name = proxies[name].now;
  }
  return name || null;
}

function proxyPorts(config) {
  const ports = {};
  for (const [name, key] of [['mixed', 'mixed-port'], ['http', 'port'], ['socks', 'socks-port']]) {
    const port = Number(config?.[key]);
    if (Number.isInteger(port) && port > 0 && port <= 65535) ports[name] = port;
  }
  return ports;
}

export function createPanel({
  home = process.env.CLASHCTL_HOME || join(homedir(), 'clashctl'),
  data = process.env.PLUGIN_DATA || join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'mihomo-panel'),
  execute = run,
  request = fetch,
} = {}) {
  const resources = join(home, 'resources');
  const healthStore = createHealthStore(data, home);
  let job;
  let switching = false;

  function command(args, timeout, input = '') {
    const running = execute('bash', [bridge, ...args], {
      env: { ...process.env, CLASHCTL_HOME: home }, timeout,
    });
    running.child.stdin.on('error', () => {});
    running.child.stdin.end(input);
    return running;
  }

  async function proxyEnabled() {
    const { stdout } = await command(['status'], 10000);
    return stdout.trim() === 'on';
  }

  async function yaml(expression, file) {
    try {
      const { stdout } = await execute(join(home, 'bin', 'yq'), ['-o=json', expression, file], { timeout: 10000 });
      return JSON.parse(stdout);
    } catch {
      throw new Error('无法读取 clashctl 配置。请检查 CLASHCTL_HOME、内置 yq 和订阅配置文件。');
    }
  }

  function readProfiles() {
    return yaml('{"current": .use, "profiles": [(.profiles // [])[] | {"name": .name, "path": .path}]}', join(resources, 'profiles.yaml'));
  }

  function readRuntime() {
    return yaml('{"address": ."external-controller", "secret": .secret, "mixed-port": ."mixed-port", "port": .port, "socks-port": ."socks-port"}', join(resources, 'runtime.yaml'));
  }

  function readSource(profile) {
    if (!profile.path) throw new Error('订阅配置文件路径缺失。');
    const file = isAbsolute(profile.path) ? profile.path : join(resources, profile.path);
    return yaml('{"nodes": [(.proxies // [])[] | .name], "providers": ((."proxy-providers" // {}) | to_entries | map({"name": .key, "nodes": [(.value.payload // [])[] | .name]}))}', file);
  }

  function sourceNodes(source, proxies = {}, providers = {}, measurements = new Map()) {
    const entries = new Map();
    const add = (name, provider, live) => {
      if (typeof name !== 'string' || !name) return;
      const id = nodeKey(provider, name);
      let delay = live ? latestHealth(live) : undefined;
      if (measurements.has(id)) delay = measurements.get(id);
      const status = delay === undefined ? 'unknown' : delay === null ? 'down' : 'up';
      entries.set(id, { id, name, provider, loaded: Boolean(live), status, delay: delay ?? null });
    };
    for (const name of source.nodes) add(name, null, Object.hasOwn(proxies, name) ? proxies[name] : null);
    for (const { name, nodes } of source.providers) {
      const live = Object.hasOwn(providers, name) ? providers[name].proxies : null;
      if (live) {
        for (const proxy of live) add(proxy.name, name, proxy);
      } else {
        for (const node of nodes) add(node, name, null);
        for (const id of measurements.keys()) {
          const [provider, node] = JSON.parse(id);
          if (provider === name) add(node, name, null);
        }
      }
    }
    return [...entries.values()];
  }

  async function liveState(source, measurements, runtime) {
    const config = runtime ?? await readRuntime();
    const api = makeController(config.address, config.secret, request);
    const [{ proxies }, liveConfig, { rules }, { providers }] = await Promise.all([
      api('/proxies'), api('/configs'), api('/rules'),
      source.providers.length ? api('/providers/proxies') : { providers: {} },
    ]);
    const nodes = sourceNodes(source, proxies, providers, measurements);
    const normalizedMode = String(liveConfig.mode).toLowerCase();
    const loadedNames = new Map();
    for (const node of nodes) {
      if (node.loaded) loadedNames.set(node.name, (loadedNames.get(node.name) ?? 0) + 1);
    }
    const groups = Object.entries(proxies)
      .filter(([, group]) => group.type === 'Selector' && !group.hidden && Array.isArray(group.all))
      .map(([name, group]) => ({
        name,
        selected: selectedNode(proxies, group),
        members: group.all.filter((member) => loadedNames.get(member) === 1),
      }))
      .filter((group) => group.members.length && (normalizedMode === 'global' || group.name !== 'GLOBAL'));
    const match = rules.findLast((rule) => String(rule.type).toLowerCase() === 'match')?.proxy;
    const defaultGroup = groups.find((group) => group.name === (normalizedMode === 'global' ? 'GLOBAL' : match)) ?? groups[0];
    return { api, nodes, groups, defaultGroup: defaultGroup?.name ?? null, ports: proxyPorts({ ...config, ...liveConfig }) };
  }

  async function loadDashboard() {
    const [{ current, profiles }, enabled, runtime] = await Promise.all([
      readProfiles(), proxyEnabled().catch(() => null), readRuntime().catch(() => null),
    ]);
    let groups = [];
    let defaultGroup = null;
    let ports = proxyPorts(runtime);
    const subscriptions = await Promise.all(profiles.map(async (profile) => {
      const row = { name: profile.name, active: profile.name === current, nodes: [] };
      try {
        const [source, measurements] = await Promise.all([readSource(profile), healthStore.read(profile)]);
        row.nodes = sourceNodes(source, {}, {}, measurements);
        if (row.active && enabled !== false) {
          ({ nodes: row.nodes, groups, defaultGroup, ports } = await liveState(source, measurements, runtime));
        }
      } catch (error) {
        row.error = error.message;
      }
      return row;
    }));
    return { current, profiles: subscriptions, groups, defaultGroup, enabled, ports };
  }

  function requireProfile(meta, name, activeOnly) {
    if (activeOnly && name !== meta.current) throw new Error('只有当前订阅已加载到 Mihomo，请刷新后重试。');
    const profile = meta.profiles.find((entry) => entry.name === name);
    if (!profile) throw new Error('订阅已不存在，请刷新后重试。');
    return profile;
  }

  function requireIdle() {
    if (job?.phase === 'running' || switching) throw new Error('另一项操作正在进行，请稍后重试。');
  }

  async function update(profile) {
    if (profile.name.startsWith('-')) throw new Error('订阅名称不能以 - 开头。');
    try {
      await command(['update', profile.name], 120000);
    } catch (error) {
      // clashctl prints subscription URLs in its output. Keep them on the server.
      if (error.killed) throw new Error('更新订阅超时，请在 SSH 终端检查 clashctl 状态。');
      throw new Error('clashctl 更新失败，请在 SSH 终端检查 clashctl sub update 的输出。');
    }
    return `已更新订阅 ${profile.name}`;
  }

  async function useProfile(profile) {
    if (!profile.name || profile.name.startsWith('-')) throw new Error('订阅名称无效。');
    const wasEnabled = await proxyEnabled();
    let failure;
    try {
      await command(['use', profile.name], 120000);
    } catch (error) {
      failure = error;
    }
    const { current } = await readProfiles();
    if (current !== profile.name) {
      if (failure?.killed) throw new Error('切换订阅超时，请刷新面板确认当前订阅。');
      throw new Error('切换订阅失败，请检查订阅文件和 clashctl 日志。');
    }
    if (wasEnabled) {
      const config = await readRuntime();
      const api = makeController(config.address, config.secret, request);
      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          await api('/version', { timeout: 1500 });
          return `已切换到订阅 ${profile.name}`;
        } catch {
          await wait(300);
        }
      }
      throw new Error(`订阅已切换到 ${profile.name}，Mihomo 暂未恢复，请检查服务日志。`);
    }
    if (failure) throw new Error(`订阅已切换到 ${profile.name}，请检查 clashctl 日志。`);
    return `已切换到订阅 ${profile.name}`;
  }

  async function deleteProfile(profile) {
    if (!profile.name || profile.name.startsWith('-')) throw new Error('订阅名称无效。');
    try {
      await command(['delete', profile.name], 90000);
    } catch (error) {
      if (error.killed) throw new Error('删除订阅超时，请刷新订阅列表。');
      throw new Error('删除订阅失败，请检查该订阅是否正在使用。');
    }
    const { profiles } = await readProfiles();
    if (profiles.some(({ name }) => name === profile.name)) throw new Error('订阅仍在列表中，请在 SSH 终端检查 clashctl。');
    const deleted = `已删除订阅 ${profile.name}`;
    try {
      await healthStore.remove(profile);
    } catch {
      return `${deleted}，测速缓存清理失败。`;
    }
    return deleted;
  }

  async function test(profile, operation) {
    const { api, nodes: configured } = await liveState(await readSource(profile));
    const nodes = configured.filter((node) => node.loaded);
    if (!nodes.length) throw new Error('当前订阅没有已加载的节点可供测试。');
    operation.total = nodes.length;
    const measured = new Map();
    let failures = 0;
    let next = 0;
    const query = new URLSearchParams({ url: testUrl, timeout: String(testTimeout), expected: '204' });
    const worker = async () => {
      while (next < nodes.length) {
        const { id, name, provider } = nodes[next++];
        const encoded = encodeURIComponent(name);
        const path = provider === null ? `/proxies/${encoded}/delay`
          : `/providers/proxies/${encodeURIComponent(provider)}/${encoded}/healthcheck`;
        let delay;
        try {
          const result = await api(`${path}?${query}`, { timeout: testTimeout + 3000 });
          delay = result.delay > 0 ? result.delay : null;
        } catch (error) {
          if ([503, 504].includes(error.status)) delay = null;
          else failures++;
        }
        if (delay !== undefined) measured.set(id, delay);
        operation.done++;
      }
    };
    await Promise.all(Array.from({ length: Math.min(12, nodes.length) }, worker));
    if (measured.size) {
      const previous = await healthStore.read(profile);
      try {
        await healthStore.save(profile, new Map([...previous, ...measured]));
      } catch {
        throw new Error('测速已完成，但无法保存上次测速记录。');
      }
    }
    if (failures) throw new Error(`${failures} 个节点的测试请求失败，保留这些节点的历史状态。`);
    return '连通性测试完成';
  }

  async function setProxy(enabled) {
    try {
      await command([enabled ? 'on' : 'off'], 30000);
    } catch {
      if (await proxyEnabled() !== enabled) {
        throw new Error(`代理${enabled ? '启动' : '停止'}失败，请在 SSH 终端检查 clashctl 状态。`);
      }
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      if (await proxyEnabled() === enabled) return enabled ? '代理已开启' : '代理已关闭';
      await wait(300);
    }
    throw new Error('代理服务状态没有按预期变化，请检查 clashctl。');
  }

  async function importProfile(link) {
    try {
      const { stdout } = await command(['import'], 120000, `${link}\n`);
      return `已导入订阅 ${stdout.trim()}`;
    } catch (error) {
      if (error.code === 10) throw new Error('该订阅链接已导入。');
      if (error.killed) throw new Error('导入订阅超时，请检查下载链接后重试。');
      throw new Error('导入订阅失败，请检查链接和服务器网络。');
    }
  }

  function validateLink(value) {
    const link = typeof value === 'string' ? value.trim() : '';
    try {
      if (/[\s\x00-\x1f\x7f]/u.test(link) || !['http:', 'https:'].includes(new URL(link).protocol)) throw new Error();
    } catch {
      throw new Error('请输入有效的 HTTP 或 HTTPS 订阅链接。');
    }
    return link;
  }

  function startJob(kind, profile, task) {
    requireIdle();
    const operation = { kind, profile, phase: 'running', done: 0, total: 0 };
    job = operation;
    void task(operation).then((message) => {
      operation.phase = 'done';
      operation.message = message;
    }, (error) => {
      operation.phase = 'failed';
      operation.message = error.message;
    });
    return { job: { ...operation } };
  }

  async function select({ profile: expected, group: groupName, node: nodeId }) {
    const profile = requireProfile(await readProfiles(), expected, true);
    requireIdle();
    switching = true;
    try {
      const { api, nodes, groups } = await liveState(await readSource(profile));
      const node = nodes.find(({ id }) => id === nodeId);
      const group = groups.find(({ name }) => name === groupName);
      if (!node || !group?.members.includes(node.name)) throw new Error('该节点不在所选策略组中，请刷新后重试。');
      requireProfile(await readProfiles(), expected, true);
      await api(`/proxies/${encodeURIComponent(groupName)}`, { method: 'PUT', body: { name: node.name } });
      return { message: `已切换到 ${node.name}` };
    } finally {
      switching = false;
    }
  }

  return async (args) => {
    if (args.action === 'update' || args.action === 'test') {
      const profile = requireProfile(await readProfiles(), args.profile, args.action === 'test');
      return startJob(args.action, profile.name, (operation) => args.action === 'update' ? update(profile) : test(profile, operation));
    }
    if (args.action === 'use') {
      const meta = await readProfiles();
      const profile = requireProfile(meta, args.profile, false);
      return startJob(args.action, profile.name, () => meta.current === profile.name
        ? Promise.resolve(`当前正在使用订阅 ${profile.name}`)
        : useProfile(profile));
    }
    if (args.action === 'delete') {
      const meta = await readProfiles();
      const profile = requireProfile(meta, args.profile, false);
      if (profile.name === meta.current) throw new Error('正在使用的订阅需先切换，再删除。');
      return startJob(args.action, profile.name, () => deleteProfile(profile));
    }
    if (args.action === 'set_proxy') {
      if (typeof args.enabled !== 'boolean') throw new Error('缺少所需的代理状态。');
      return startJob(args.action, null, () => setProxy(args.enabled));
    }
    if (args.action === 'import') {
      const link = validateLink(args.url);
      return startJob(args.action, null, () => importProfile(link));
    }
    if (args.action === 'select') return select(args);
    if (args.action !== 'read') throw new Error('未知操作。');
    if (args.progressOnly) return { job };
    try {
      return { snapshot: await loadDashboard(), job };
    } catch (error) {
      return { error: error.message, job };
    }
  };
}
