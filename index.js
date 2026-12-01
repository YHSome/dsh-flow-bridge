/**
 * 流程图转桥 · Flow Bridge —— Host 半.
 *
 *  1. `flow_bridge`：模型发布/更新业务流程图（**一个会话可以有多张**，用 title / flowId 区分）。
 *  2. `flow_bridge_read`：模型读本会话所有图（带行号）+ 用户在图上改了什么（变更在第 x–y 行）。
 *  3. GET  /api/flow-bridge/state  —— 客户端取图（发布版 + 每张图的待处理草稿 + 变更行号）。
 *  4. POST /api/flow-bridge/edit   —— 客户端把用户改过的图存成草稿（按图 id 存）。
 *
 * 真相分两层：发布版（模型写的，同时写进会话日志）与草稿（用户改的，等人来处理）。
 * 模型重新发布某张图时，那张图的草稿被吸收，草稿消失。
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const inject = ['tools']

const TOOL_NAME = 'flow_bridge'
const READ_TOOL_NAME = 'flow_bridge_read'
const ROUTE_PATH = '/api/flow-bridge/state'
const EDIT_PATH = '/api/flow-bridge/edit'

const STATE_DIR = join(tmpdir(), 'dsh-flow-bridge')
const STATE_FILE = join(STATE_DIR, 'state.json')
const MAX_FLOWS = 60
const MAX_CHARTS_PER_SESSION = 8

const MAX_NODES = 60
const MAX_EDGES = 120

const KIND_ALIASES = new Map([
  ['开始', 'start'],
  ['start', 'start'],
  ['处理', 'process'],
  ['process', 'process'],
  ['输入', 'input'],
  ['input', 'input'],
  ['输出', 'output'],
  ['output', 'output'],
  ['判断', 'decision'],
  ['分支', 'decision'],
  ['decision', 'decision'],
  ['循环', 'loop'],
  ['loop', 'loop'],
  ['函数', 'function'],
  ['function', 'function'],
  ['返回', 'return'],
  ['return', 'return'],
  ['待做', 'todo'],
  ['todo', 'todo'],
  ['异常', 'error'],
  ['错误', 'error'],
  ['error', 'error'],
  ['结束', 'end'],
  ['end', 'end'],
])

const EDGE_ALIASES = new Map([
  ['顺序', 'normal'],
  ['normal', 'normal'],
  ['分支', 'branch'],
  ['branch', 'branch'],
  ['循环', 'loop'],
  ['loop', 'loop'],
  ['异常', 'error'],
  ['error', 'error'],
  ['异步', 'async'],
  ['async', 'async'],
])

const KIND_LABEL = {
  start: '开始',
  process: '处理',
  input: '输入',
  output: '输出',
  decision: '判断',
  loop: '循环',
  function: '函数',
  return: '返回',
  todo: '待做',
  error: '异常',
  end: '结束',
}

const EDGE_LABEL = {
  normal: '顺序',
  branch: '分支',
  loop: '循环',
  error: '异常',
  async: '异步',
}

const text = (value, max) => {
  const raw = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
  const trimmed = raw.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

const coordinate = (value) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return undefined
  return Math.max(0, Math.min(100000, Math.round(number)))
}

const kindOf = (value) => KIND_ALIASES.get(typeof value === 'string' ? value.trim() : '') ?? 'process'
const edgeKindOf = (value) => EDGE_ALIASES.get(typeof value === 'string' ? value.trim() : '') ?? 'normal'

function normalizeGraph(args) {
  const rawNodes = Array.isArray(args?.nodes) ? args.nodes : []
  const nodes = []
  const seen = new Set()
  for (const raw of rawNodes) {
    if (!raw || typeof raw !== 'object') continue
    const id = text(raw.id, 60) || `n${nodes.length + 1}`
    if (seen.has(id)) continue
    seen.add(id)
    const node = {
      id,
      label: text(raw.label, 90) || id,
      kind: kindOf(raw.kind),
      group: text(raw.group, 40),
      detail: text(raw.detail, 600),
    }
    const x = coordinate(raw.x)
    const y = coordinate(raw.y)
    if (x !== undefined && y !== undefined) {
      node.x = x
      node.y = y
    }
    nodes.push(node)
    if (nodes.length >= MAX_NODES) break
  }

  const ids = new Set(nodes.map((node) => node.id))
  const edges = []
  const seenEdges = new Set()
  for (const raw of Array.isArray(args?.edges) ? args.edges : []) {
    if (!raw || typeof raw !== 'object') continue
    const from = text(raw.from, 60)
    const to = text(raw.to, 60)
    if (!ids.has(from) || !ids.has(to)) continue
    const label = text(raw.label, 60)
    const key = `${from}>${to}>${label}`
    if (seenEdges.has(key)) continue
    seenEdges.add(key)
    edges.push({ from, to, label, kind: edgeKindOf(raw.kind) })
    if (edges.length >= MAX_EDGES) break
  }

  return {
    title: text(args?.title, 90) || '业务流程',
    summary: text(args?.summary, 300),
    nodes,
    edges,
  }
}

/* ---------------- 桥语言骨架（流程图 → Python 中文方言） ---------------- */

/**
 * 照「流程图转桥」的生成器规则，把图铺成桥语言骨架：
 *   开始/结束 → 注释；处理 → 待办占位；判断 → 如果/否则如果/否则；
 *   循环 → 当 …；函数 → 定义 …；待做 → TODO + 通过；返回 → 返回；
 *   被走到多次（汇合点/循环头）的节点挂「标记」，后到的分支用「跳转到」。
 * 同时给出「节点/连线 → 第几行」的映射，供 diff 报「变更在第 x–y 行」。
 */
function buildBridge(graph) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : []
  const edges = Array.isArray(graph?.edges) ? graph.edges : []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const out = new Map(nodes.map((node) => [node.id, []]))
  for (const edge of edges) {
    if (byId.has(edge.from) && byId.has(edge.to)) out.get(edge.from).push(edge)
  }

  const lines = []
  const lineOf = new Map()
  const edgeLine = new Map()
  const keyOf = (edge) => `${edge.from}>${edge.to}`

  // 有限深度统计访问次数：>1 的节点需要「标记」
  const visits = new Map()
  const walk = (id, depth) => {
    if (depth > 30) return
    const seen = (visits.get(id) ?? 0) + 1
    visits.set(id, seen)
    if (seen > 2) return
    for (const edge of out.get(id) ?? []) walk(edge.to, depth + 1)
  }
  for (const node of nodes) if (!visits.has(node.id)) walk(node.id, 0)

  const labelOf = new Map()
  let labelSeq = 0
  const labelFor = (id) => {
    if (!labelOf.has(id)) labelOf.set(id, `步骤_${++labelSeq}`)
    return labelOf.get(id)
  }

  const push = (text, nodeId, edgeKey) => {
    lines.push(text)
    const line = lines.length
    if (nodeId && !lineOf.has(nodeId)) lineOf.set(nodeId, line)
    if (edgeKey) edgeLine.set(edgeKey, line)
    return line
  }

  const emitted = new Set()

  const emit = (id, depth, parentEdge) => {
    const node = byId.get(id)
    if (!node) return
    const pad = '    '.repeat(depth)
    const edgeKey = parentEdge ? keyOf(parentEdge) : undefined

    if (emitted.has(id)) {
      push(`${pad}跳转到 ${labelFor(id)}`, null, edgeKey)
      return
    }
    emitted.add(id)

    if ((visits.get(id) ?? 0) > 1) push(`${pad}标记 ${labelFor(id)}`, id, edgeKey)
    else if (edgeKey) {
      // 单出边：把这根线记在节点自己那行上
      const probe = lines.length + 1
      edgeLine.set(edgeKey, probe)
    }

    if (depth > 12) {
      push(`${pad}# 层级太深先收口：${node.label}`, id)
      return
    }

    switch (node.kind) {
      case 'end':
        push(`${pad}# 结束：${node.label}`, id)
        return
      case 'return':
        push(`${pad}返回`, id, edgeKey)
        return
      case 'todo':
        push(`${pad}# TODO 待实现：${node.label}`, id, edgeKey)
        if (node.detail) push(`${pad}#   ${node.detail}`)
        push(`${pad}通过`)
        return
      case 'input':
        push(`${pad}值_${node.id} = 输入("${node.label}")`, id, edgeKey)
        break
      case 'output':
        push(`${pad}输出("${node.label}")`, id, edgeKey)
        break
      case 'function': {
        const name = String(node.label).replace(/[^\u4e00-\u9fa5A-Za-z0-9_]/g, '') || `功能_${node.id}`
        push(`${pad}定义 ${name}():`, id, edgeKey)
        if (node.detail) push(`${pad}    # ${node.detail}`)
        const children = out.get(id) ?? []
        if (!children.length) push(`${pad}    通过`)
        for (const edge of children) emit(edge.to, depth + 1, edge)
        return
      }
      case 'error': {
        push(`${pad}尝试:`, id, edgeKey)
        if (node.detail) push(`${pad}    # ${node.detail}`)
        const children = out.get(id) ?? []
        if (!children.length) push(`${pad}    通过`)
        for (const edge of children) emit(edge.to, depth + 1, edge)
        return
      }
      case 'decision': {
        push(`${pad}# 判断：${node.label}`, id, edgeKey)
        const branches = out.get(id) ?? []
        if (!branches.length) {
          push(`${pad}通过`)
          return
        }
        branches.forEach((edge, index) => {
          const label = edge.label || `条件${index + 1}`
          const last = index === branches.length - 1
          const keyword = index === 0 ? '如果' : last && !edge.label ? '否则' : '否则如果'
          const line = push(`${pad}${keyword} ${label}:`, null, keyOf(edge))
          emit(edge.to, depth + 1, edge)
          if (lines.length === line) push(`${pad}    通过`)
        })
        return
      }
      case 'loop': {
        push(`${pad}# 循环：${node.label}`, id, edgeKey)
        const branches = out.get(id) ?? []
        if (!branches.length) {
          push(`${pad}通过`)
          return
        }
        const bodyEdge = branches.find((edge) => edge.kind === 'loop') ?? branches[0]
        const restEdge = branches.find((edge) => edge !== bodyEdge)
        const line = push(`${pad}当 ${bodyEdge.label || '条件'}:`, null, keyOf(bodyEdge))
        emit(bodyEdge.to, depth + 1, bodyEdge)
        if (lines.length === line) push(`${pad}    通过`)
        if (restEdge) emit(restEdge.to, depth, restEdge)
        return
      }
      default: {
        push(`${pad}# 处理：${node.label}`, id, edgeKey)
        if (node.detail) push(`${pad}#   ${node.detail}`)
        push(`${pad}通过`)
        break
      }
    }

    for (const edge of out.get(id) ?? []) emit(edge.to, depth, edge)
  }

  lines.push(`# 桥语言骨架：${graph?.title || '业务流程'}`)
  if (graph?.summary) lines.push(`# ${graph.summary}`)
  lines.push('# 由流程图生成，只表达结构，不要原样交付')
  lines.push('')

  const starts = nodes.filter((node) => node.kind === 'start')
  const roots = starts.length ? starts : nodes.slice(0, 1)
  for (const root of roots) emit(root.id, 0, null)
  for (const node of nodes) if (!emitted.has(node.id)) emit(node.id, 0, null)
  if (!nodes.length) lines.push('# （这张图还是空的）')

  return { lines, lineOf, edgeLine }
}

function diffGraph(base, next) {
  const changes = []
  const baseNodes = new Map((base?.nodes ?? []).map((node) => [node.id, node]))
  const nextNodes = new Map((next?.nodes ?? []).map((node) => [node.id, node]))

  for (const [id, node] of nextNodes) {
    const before = baseNodes.get(id)
    if (!before) {
      changes.push({ kind: 'node-added', nodeId: id, text: `新增节点 ${id}「${node.label}」` })
      continue
    }
    const fields = []
    if (before.label !== node.label) fields.push(`名称「${before.label}」→「${node.label}」`)
    if (before.kind !== node.kind) fields.push(`类型 ${KIND_LABEL[before.kind] ?? before.kind}→${KIND_LABEL[node.kind] ?? node.kind}`)
    if ((before.group ?? '') !== (node.group ?? '')) fields.push(`模块「${before.group || '（无）'}」→「${node.group || '（无）'}」`)
    if ((before.detail ?? '') !== (node.detail ?? '')) fields.push('说明已改')
    if (fields.length) changes.push({ kind: 'node-changed', nodeId: id, text: `节点 ${id}「${node.label}」${fields.join('，')}` })
  }

  for (const [id, node] of baseNodes) {
    if (nextNodes.has(id)) continue
    changes.push({ kind: 'node-removed', nodeId: id, text: `删除了节点 ${id}「${node.label}」` })
  }

  const keyOf = (edge) => `${edge.from}>${edge.to}`
  const baseEdges = new Map((base?.edges ?? []).map((edge) => [keyOf(edge), edge]))
  const nextEdges = new Map((next?.edges ?? []).map((edge) => [keyOf(edge), edge]))

  for (const [key, edge] of nextEdges) {
    const before = baseEdges.get(key)
    if (!before) {
      changes.push({ kind: 'edge-added', edgeKey: key, text: `新增连线 ${edge.from} → ${edge.to}${edge.label ? `（${edge.label}）` : ''}` })
      continue
    }
    const fields = []
    if ((before.label ?? '') !== (edge.label ?? '')) fields.push(`条件「${before.label || '（无）'}」→「${edge.label || '（无）'}」`)
    if (before.kind !== edge.kind) fields.push(`连线类型 ${EDGE_LABEL[before.kind] ?? before.kind}→${EDGE_LABEL[edge.kind] ?? edge.kind}`)
    if (fields.length) changes.push({ kind: 'edge-changed', edgeKey: key, text: `连线 ${edge.from} → ${edge.to} ${fields.join('，')}` })
  }

  for (const [key, edge] of baseEdges) {
    if (nextEdges.has(key)) continue
    changes.push({ kind: 'edge-removed', edgeKey: key, text: `删除了连线 ${edge.from} → ${edge.to}` })
  }

  return changes
}

/** 把改动落到「桥语言骨架」的行号上：删除的用旧骨架，其余用新骨架。 */
function locateChanges(base, next) {
  const nextBridge = buildBridge(next)
  const baseBridge = buildBridge(base ?? { nodes: [], edges: [] })
  const changes = diffGraph(base, next)
  for (const change of changes) {
    const removed = String(change.kind).endsWith('-removed')
    const source = removed ? baseBridge : nextBridge
    const line = change.nodeId ? source.lineOf.get(change.nodeId) : source.edgeLine.get(change.edgeKey)
    if (typeof line === 'number') {
      change.line = line
      change.text = `第 ${line} 行：${change.text}`
    }
  }
  changes.sort((a, b) => (a.line ?? Number.MAX_SAFE_INTEGER) - (b.line ?? Number.MAX_SAFE_INTEGER))
  return { nextBridge, changes }
}

function rangesOf(changes) {
  const lines = [...new Set(changes.map((change) => change.line).filter((line) => typeof line === 'number'))].sort((a, b) => a - b)
  const ranges = []
  for (const line of lines) {
    const last = ranges[ranges.length - 1]
    if (last && line === last[1] + 1) last[1] = line
    else ranges.push([line, line])
  }
  return ranges.map(([from, to]) => (from === to ? `第 ${from} 行` : `第 ${from}–${to} 行`)).join('、')
}

export function apply(ctx) {
  /** @type {Map<string, object>} flowId -> 发布版 */
  const flows = new Map()
  /** @type {Map<string, object>} flowId -> 用户改过的草稿 */
  const drafts = new Map()
  let revision = 0
  let sequence = 0

  const flowsOf = (sessionId) =>
    [...flows.values()].filter((flow) => flow.sessionId === sessionId).sort((a, b) => a.revision - b.revision)

  const pendingOfFlow = (flow) => {
    const draft = drafts.get(flow.id)
    if (!draft) return null
    const { changes } = locateChanges(flow, draft.graph)
    if (!changes.length) return null
    return { count: changes.length, lines: rangesOf(changes) }
  }

  const payload = () => {
    const list = [...flows.values()].sort((a, b) => b.updatedAt - a.updatedAt)
    return {
      revision,
      latest: list.length ? list[0].id : null,
      flows: list.map((flow) => {
        const draft = drafts.get(flow.id)
        return {
          ...flow,
          draft: draft ? { ...draft.graph, updatedAt: draft.updatedAt } : null,
          pending: pendingOfFlow(flow),
        }
      }),
    }
  }

  const publish = (args, sessionId) => {
    const graph = normalizeGraph(args)
    if (!graph.nodes.length) {
      const error = new Error('至少要有一个节点：nodes 为空，流程没有发布。')
      error.code = 'EMPTY_GRAPH'
      throw error
    }

    const requestedId = text(args?.flowId, 90)
    const replace = args?.replace !== false
    const sameSession = flowsOf(sessionId)

    let target = null
    if (requestedId) {
      const candidate = flows.get(requestedId)
      if (candidate && candidate.sessionId === sessionId) target = candidate
    }
    if (!target && replace) {
      target = sameSession.find((flow) => flow.title === graph.title) ?? null
    }

    if (target) {
      const record = {
        ...target,
        title: graph.title,
        summary: graph.summary,
        nodes: graph.nodes,
        edges: graph.edges,
        updatedAt: Date.now(),
        revision: ++revision,
      }
      flows.set(target.id, record)
      drafts.delete(target.id)
      scheduleSave()
      return record
    }

    if (sameSession.length >= MAX_CHARTS_PER_SESSION) {
      const error = new Error(`一个会话最多 ${MAX_CHARTS_PER_SESSION} 张图，请用 flowId 更新已有的那张。`)
      error.code = 'TOO_MANY_CHARTS'
      throw error
    }

    const record = {
      id: `flow:${sessionId}:${++sequence}`,
      sessionId,
      title: graph.title,
      summary: graph.summary,
      nodes: graph.nodes,
      edges: graph.edges,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      revision: ++revision,
    }
    flows.set(record.id, record)
    scheduleSave()
    return record
  }

  /* ---------------- 落盘 ---------------- */

  let saveTimer = null
  const scheduleSave = () => {
    if (saveTimer) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      const list = [...flows.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_FLOWS)
      const data = JSON.stringify({ revision, flows: list, drafts: [...drafts.values()] })
      mkdir(STATE_DIR, { recursive: true })
        .then(() => writeFile(STATE_FILE, data, 'utf8'))
        .catch((error) => console.error('[flow-bridge] 图纸落盘失败：', error))
    }, 150)
  }

  Promise.resolve()
    .then(() => readFile(STATE_FILE, 'utf8'))
    .then((raw) => {
      const saved = JSON.parse(raw)
      if (!saved) return
      if (typeof saved.revision === 'number') revision = Math.max(revision, saved.revision)
      for (const flow of Array.isArray(saved.flows) ? saved.flows : []) {
        if (!flow || typeof flow.id !== 'string' || !Array.isArray(flow.nodes)) continue
        flows.set(flow.id, flow)
        revision = Math.max(revision, Number(flow.revision) || 0)
      }
      for (const draft of Array.isArray(saved.drafts) ? saved.drafts : []) {
        if (!draft || typeof draft.flowId !== 'string' || !draft.graph) continue
        if (!flows.has(draft.flowId)) continue
        drafts.set(draft.flowId, draft)
      }
      console.log(`[flow-bridge] 已恢复 ${flows.size} 张图、${drafts.size} 份待处理改动`)
    })
    .catch(() => {})

  /* ---------------- 工具：发布 ---------------- */

  ctx.effect(() =>
    ctx.tools.register({
      name: TOOL_NAME,
      description:
        '发布/更新「业务流程图」，用户在会话页上方（「对话」/「轨迹」右边）的「流程图」标签里查看、并且可以自己改这张图。' +
        '这张图要**完整**描述项目的业务全貌：每条业务线从入口（用户操作、外部调用）到落库、到对外响应，' +
        '判断、异常/补偿、定时任务这些关键步骤都别省，不要为了简洁把流程图画成几句摘要。' +
        '一个会话可以有多张图：整条主链路一张（10–40 个节点），按业务域拆的旁支（如后台任务、回调、风控）另起一张，用 title 区分；' +
        '更新某张时用同一个 title（或显式给 flowId），新建时用新的 title。节点多时用 group 标模块。' +
        '只画业务语义（谁在什么条件下做什么），不画文件/类/函数级细节；replace:true 表示更新而不是新建。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'nodes'],
        properties: {
          title: {
            type: 'string',
            description: '这张图的标题，写清是哪条业务线/模块，例如「订单系统 · 主链路」「支付回调 · 后台任务」。同名即更新同一张图。',
          },
          flowId: { type: 'string', description: '可选：要更新的图 id（flow_bridge_read 会给出）。给了就更新它，不受标题影响。' },
          summary: { type: 'string', description: '一句话说明这张图在讲什么，会显示在标题下方。' },
          nodes: {
            type: 'array',
            description: '业务步骤，10–40 个（一张图画不下就按业务域拆成多张）；id 唯一，edge 用 id 引用。',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'label'],
              properties: {
                id: { type: 'string', description: '本图内唯一的短标识，例如 pay、risk-check。' },
                label: { type: 'string', description: '节点名，用业务语言，例如「风控校验」。' },
                kind: {
                  type: 'string',
                  enum: ['开始', '处理', '输入', '输出', '判断', '循环', '函数', '返回', '待做', '异常', '结束'],
                  description: '节点类型，决定图形与配色。默认 处理。',
                },
                group: { type: 'string', description: '所属模块/业务域，例如「订单」「支付」「风控」；大图上用来分清区块。' },
                detail: { type: 'string', description: '点开节点时显示的实现要点：关键接口、表、校验规则、对应文件。' },
              },
            },
          },
          edges: {
            type: 'array',
            description: '连线：from → to，判断节点的每条出口配一条，label 写条件。',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['from', 'to'],
              properties: {
                from: { type: 'string', description: '起点节点 id。' },
                to: { type: 'string', description: '终点节点 id。' },
                label: { type: 'string', description: '连线说明，判断出口写条件，例如「库存充足」。' },
                kind: {
                  type: 'string',
                  enum: ['顺序', '分支', '循环', '异常', '异步'],
                  description: '连线类型，决定线型与配色。默认 顺序。',
                },
              },
            },
          },
          replace: {
            type: 'boolean',
            description: '默认 true：按 title/flowId 更新已有那张。false：强行新建一张（新 title）。',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            flowId: { type: 'string' },
            title: { type: 'string' },
            nodeCount: { type: 'integer' },
            edgeCount: { type: 'integer' },
            chartCount: { type: 'integer' },
            revision: { type: 'integer' },
          },
        },
        render: (_args, value) => [
          {
            type: 'text',
            text:
              `流程图已更新：《${value?.title ?? '业务流程'}》` +
              `（${value?.nodeCount ?? 0} 个节点 / ${value?.edgeCount ?? 0} 条连线）。` +
              `本会话共 ${value?.chartCount ?? 1} 张图，会话页上方的「流程图」标签可查看、可直接改。`,
          },
        ],
      },
      async execute(args, exec) {
        const sessionId = String(exec?.agent?.id ?? 'unknown')
        const record = publish(args, sessionId)
        return {
          ok: true,
          flowId: record.id,
          title: record.title,
          nodeCount: record.nodes.length,
          edgeCount: record.edges.length,
          chartCount: flowsOf(sessionId).length,
          revision: record.revision,
        }
      },
    }),
  )

  /* ---------------- 工具：读图 + 读改动 ---------------- */

  ctx.effect(() =>
    ctx.tools.register({
      name: READ_TOOL_NAME,
      description:
        '读取本会话的业务流程图以及用户在图上的改动。' +
        '每张图会按「流程图转桥」的生成器规则铺成**桥语言骨架**（Python 的中文方言：如果/否则如果/否则、当、定义、输出、标记/跳转到），带行号；' +
        '有改动的那张另给「变更在第 x–y 行」的清单。' +
        '用户发来「改一下流程/按我改的图做/你看一下流程图」这类消息时先调用它：' +
        '照骨架的结构实现，只改变更行涉及的节点/连线，其余保持原样；骨架只表达结构，不要原样交付；' +
        '改完用 flow_bridge（同一个 title 或 flowId）更新那张图。',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      output: {
        schema: {
          type: 'object',
          properties: {
            hasChanges: { type: 'boolean' },
            chartCount: { type: 'integer' },
            changedCharts: { type: 'string' },
            charts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  flowId: { type: 'string' },
                  title: { type: 'string' },
                  lineCount: { type: 'integer' },
                  changedLines: { type: 'string' },
                },
              },
            },
          },
        },
        render: (_args, value) => [{ type: 'text', text: value?.text ?? '' }],
      },
      async execute(_args, exec) {
        const sessionId = String(exec?.agent?.id ?? 'unknown')
        const charts = flowsOf(sessionId)
        if (!charts.length) {
          return {
            hasChanges: false,
            chartCount: 0,
            changedCharts: '',
            charts: [],
            text: '# 本会话还没有发布过流程图。\n（用户也没有可改的图。）',
          }
        }

        const entries = charts.map((flow) => {
          const draft = drafts.get(flow.id)
          const graph = draft?.graph ?? flow
          const bridge = draft ? locateChanges(flow, draft.graph) : { nextBridge: buildBridge(graph), changes: [] }
          const changes = bridge.changes
          const lines = bridge.nextBridge.lines
          return { flow, graph, lines, changes, changedLines: changes.length ? rangesOf(changes) : '' }
        })

        const withChanges = entries.filter((entry) => entry.changes.length)
        const changedCharts = withChanges.map((entry) => `《${entry.flow.title}》${entry.changedLines}`).join('、')

        const sections = [`# 本会话共 ${entries.length} 张流程图（骨架是桥语言，Python 的中文方言）`]
        for (const entry of entries) {
          sections.push(
            `- 《${entry.flow.title}》 骨架 ${entry.lines.length} 行${entry.changes.length ? `（${entry.changes.length} 处改动：${entry.changedLines}）` : '（无改动）'}`,
          )
        }

        // 有改动的给全文；没改动的只给前 2 张（避免把整个会话的图都灌进上下文）
        const detailed = entries.filter((entry) => entry.changes.length).concat(entries.filter((entry) => !entry.changes.length).slice(0, 2))
        const seen = new Set()
        for (const entry of detailed) {
          if (seen.has(entry.flow.id)) continue
          seen.add(entry.flow.id)
          sections.push(
            '',
            `## 流程图：《${entry.flow.title}》（flowId: ${entry.flow.id}，骨架共 ${entry.lines.length} 行）`,
            '',
          )
          sections.push(...entry.lines.map((line, index) => `${String(index + 1).padStart(2, '0')} | ${line}`))
          if (entry.changes.length) {
            sections.push('', '### 用户的改动（按行）', ...entry.changes.map((change) => `- ${change.text}`))
            sections.push('', `变更范围：${entry.changedLines} —— 只改这些行涉及的节点/连线，其余保持原样。`)
          }
        }

        sections.push(
          '',
          '> 上面的骨架是桥语言（`如果/否则如果/否则`、`当`、`定义`、`输出`、`标记/跳转到` 等），只表达结构，**不要原样交付**；',
          '> 按它把业务实现成用户要的语言，只有变更行涉及的部分需要改。',
        )

        return {
          hasChanges: withChanges.length > 0,
          chartCount: entries.length,
          changedCharts,
          charts: entries.map((entry) => ({
            flowId: entry.flow.id,
            title: entry.flow.title,
            lineCount: entry.lines.length,
            changedLines: entry.changedLines,
          })),
          text: sections.join('\n'),
        }
      },
    }),
  )

  /* ---------------- 系统提示词 ---------------- */

  ctx.effect(() => {
    const systemPrompt = ctx.get('systemPrompt')
    if (!systemPrompt) return
    return systemPrompt.section({
      name: 'flow-bridge',
      order: 205,
      text:
        '## 业务流程图（flow_bridge / flow_bridge_read）\n' +
        '「流程图」标签展示项目的业务全貌：**一个会话可以有多张图**（主链路一张，后台任务/回调/风控等按业务域各一张），用户还能自己拖动、增删、改字段。\n' +
        '- **图要完整**：每条业务线从入口到落库、到对外响应，判断、异常/补偿、定时任务都要有；不要为了简洁把流程压成几句摘要。一张塞不下就拆成多张，别硬塞。\n' +
        '- 用户提出「改流程 / 按我改的图做 / 你看一下流程图」这类消息时，**先调用 `flow_bridge_read`**：它把图铺成**桥语言骨架**（Python 中文方言，带行号），并给出「变更在第 x–y 行」；\n' +
        '- 拿到变更后，只围绕这些行涉及的节点/连线做实现，其余业务保持原样，并在回复里点名你改了哪几行；\n' +
        '- 不要忽略用户在图上的改动，也不要把改动当成整张重画——它们是对现有项目的增量修正；\n' +
        '- 完成实现后调用 `flow_bridge` 更新**那张**图（同一个 title 或显式 flowId），需要时再补一张新图；更新会清掉该图的待处理改动；\n' +
        '- 图是业务语义（谁在什么条件下做什么），不要文件、类、函数级细节。\n' +
        '用户在会话页「对话 | 轨迹」右边的「流程图」标签里查看和编辑这些图。',
    })
  })

  /* ---------------- HTTP：首屏快照 / 取图 / 存草稿 ---------------- */

  ctx.effect(() => {
    const webServer = ctx.get('webServer')
    if (!webServer || typeof webServer.tapIndex !== 'function') return
    return webServer.tapIndex((html) => {
      try {
        const data = JSON.stringify(payload()).replace(/</g, '\\u003c')
        const script = `<script>window.__FLOW_BRIDGE_STATE__=${data};</script>`
        return typeof html === 'string' && html.includes('</head>') ? html.replace('</head>', `${script}</head>`) : html
      } catch {
        return html
      }
    })
  })

  const json = (value, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })

  ctx.effect(() => {
    const connection = ctx.get('connection')
    const register = connection?.fetch?.register
    if (typeof register !== 'function') return
    const releases = []
    let cancelled = false

    const add = (route) => {
      Promise.resolve(register.call(connection.fetch, route)).then(
        (dispose) => {
          if (cancelled) {
            Promise.resolve(dispose()).catch(() => {})
            return
          }
          releases.push(dispose)
        },
        (error) => console.error('[flow-bridge] 路由注册失败：', route.path, error),
      )
    }

    add({
      path: ROUTE_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async () => json(payload()),
    })

    add({
      path: EDIT_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        let body
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, error: 'bad-json' }, 400)
        }
        const sessionId = String(body?.sessionId ?? '')
        const flowId = String(body?.flowId ?? '')
        if (!sessionId || !flowId) return json({ ok: false, error: 'missing-ids' }, 400)
        const flow = flows.get(flowId)
        if (!flow || flow.sessionId !== sessionId) return json({ ok: false, error: 'unknown-chart' }, 404)

        if (body?.reset === true) {
          const existed = drafts.delete(flowId)
          if (existed) revision += 1
          scheduleSave()
          return json({ ok: true, revision, changed: false, pending: null })
        }

        const graph = normalizeGraph(body?.graph)
        if (!graph.nodes.length) return json({ ok: false, error: 'empty-graph' }, 400)

        drafts.set(flowId, {
          flowId,
          sessionId,
          graph,
          baseRevision: Number(body?.baseRevision) || 0,
          updatedAt: Date.now(),
        })
        revision += 1
        scheduleSave()
        const pending = pendingOfFlow(flow)
        return json({ ok: true, revision, changed: Boolean(pending), pending })
      },
    })

    return () => {
      cancelled = true
      for (const release of releases) {
        try {
          Promise.resolve(release()).catch(() => {})
        } catch {}
      }
    }
  })
}
