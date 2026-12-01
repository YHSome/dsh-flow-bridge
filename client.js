/**
 * 流程图转桥 · Flow Bridge —— Client 半.
 *
 * 对话页「对话 | 轨迹」右边多一个「流程图」标签，一页里同时是「看」和「改」：
 *  · 看：从上往下自动排版、拖动平移、滚轮缩放、点节点看实现要点；
 *  · 改：拖节点改位置、右栏改名称/类型/模块/说明、从底部小圆点拖出连线、
 *        Delete 删节点或连线、图纸标题/说明也能改；改动 600ms 内自动存草稿，
 *        草稿再交给模型（flow_bridge_read 会带「变更在第 x–y 行」）。
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-flow-bridge',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef } = React

    const VIEW_ID = 'flow-bridge'
    const NS = 'flowBridge'
    const POLL_MS = 1500
    const API_CANDIDATES = ['/api/flow-bridge/state', '/flow-bridge/state', '/api/api/flow-bridge/state']

    const NODE_W = 178
    const NODE_H = 56
    const LAYER_GAP = 52
    const SIBLING_GAP = 32
    const PAD = 48
    const MIN_SCALE = 0.2
    const MAX_SCALE = 2.5

    const KINDS = ['start', 'process', 'input', 'output', 'decision', 'loop', 'function', 'return', 'todo', 'error', 'end']
    const EDGE_KINDS = ['normal', 'branch', 'loop', 'error', 'async']

    const DICTS = {
      zh: {
        viewLabel: '流程图',
        title: '业务流程图',
        emptyTitle: '这张会话还没有流程图',
        emptyHint: '让 AI 写业务代码时，它会把自己对整个项目的业务理解发布成图（调用 flow_bridge）。发布后你可以直接在这张图上改。',
        refresh: '刷新',
        fit: '适应',
        addNode: '新增节点',
        relayout: '重排',
        reset: '放弃改动',
        syncing: '同步中…',
        synced: '已同步',
        pending: (lines) => `待处理改动 · ${lines}`,
        loading: '正在连接流程图服务…',
        offline: '读不到流程数据（/api/flow-bridge/state 未响应）。插件已启用时会自动重试。',
        noDetail: '这条流程还没写实现要点。',
        nodeCount: (count) => `${count} 个节点`,
        kind: '类型',
        group: '模块',
        inOut: '上下游',
        close: '关闭',
        dragHint: '拖节点改位置 · 空白处拖平移 · 滚轮缩放 · 节点底部小圆点拖出连线 · Delete 删除',
        legend: '顺序',
        legendBranch: '分支',
        legendLoop: '循环',
        legendExit: '出口',
        legendError: '异常',
        legendTodo: '待做',
        panelNode: '节点属性',
        panelEdge: '连线属性',
        panelGraph: '图纸属性',
        hidePanel: '收起属性栏',
        showPanel: '展开属性栏',
        collapseHeader: '收起顶栏',
        expandHeader: '展开顶栏',
        name: '名称',
        detail: '说明',
        edgeLabel: '条件',
        edgeKind: '连线类型',
        deleteNode: '删除节点',
        deleteEdge: '删除连线',
        graphTitle: '标题',
        graphSummary: '一句话说明',
        hintIdle: '点节点改属性；从节点底部的小圆点拖到另一个节点上，就连一条线。',
        newLabel: '新节点',
        connectHint: '拖到目标节点上完成连线',
        kinds: {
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
        },
        edgeKinds: {
          normal: '顺序',
          branch: '分支',
          loop: '循环',
          error: '异常',
          async: '异步',
        },
      },
      en: {
        viewLabel: 'Flow',
        title: 'Business flow',
        emptyTitle: 'No flow in this session yet',
        emptyHint: 'When the agent writes business code it publishes the whole project flow here. After that you can edit it right on the diagram.',
        refresh: 'Refresh',
        fit: 'Fit',
        addNode: 'New step',
        relayout: 'Re-layout',
        reset: 'Discard',
        syncing: 'Saving…',
        synced: 'Saved',
        pending: (lines) => `Pending change · ${lines}`,
        loading: 'Connecting to the flow service…',
        offline: 'The flow data is unavailable (/api/flow-bridge/state did not answer). Retrying while the plugin is enabled.',
        noDetail: 'This step has no implementation notes yet.',
        nodeCount: (count) => `${count} nodes`,
        kind: 'Kind',
        group: 'Module',
        inOut: 'Links',
        close: 'Close',
        dragHint: 'Drag steps · drag background to pan · wheel to zoom · drag the dot below a step to link · Delete removes',
        legend: 'Sequence',
        legendBranch: 'Branch',
        legendLoop: 'Loop',
        legendExit: 'Exit',
        legendError: 'Error',
        legendTodo: 'Todo',
        panelNode: 'Step',
        panelEdge: 'Edge',
        panelGraph: 'Diagram',
        hidePanel: 'Hide inspector',
        showPanel: 'Show inspector',
        collapseHeader: 'Collapse toolbar',
        expandHeader: 'Expand toolbar',
        name: 'Name',
        detail: 'Notes',
        edgeLabel: 'Condition',
        edgeKind: 'Edge kind',
        deleteNode: 'Delete step',
        deleteEdge: 'Delete edge',
        graphTitle: 'Title',
        graphSummary: 'Summary',
        hintIdle: 'Click a step to edit it; drag from the dot below a step onto another step to link them.',
        newLabel: 'New step',
        connectHint: 'Drop on a step to link',
        kinds: {
          start: 'Start',
          process: 'Process',
          input: 'Input',
          output: 'Output',
          decision: 'Decision',
          loop: 'Loop',
          function: 'Function',
          return: 'Return',
          todo: 'Todo',
          error: 'Error',
          end: 'End',
        },
        edgeKinds: {
          normal: 'Sequence',
          branch: 'Branch',
          loop: 'Loop',
          error: 'Error',
          async: 'Async',
        },
      },
    }
    DICTS['zh-CN'] = DICTS.zh
    DICTS['en-US'] = DICTS.en

    /* ---------------- 文本与几何 ---------------- */

    const charWidth = (char, fontSize) => (/[\u2e80-\uffef]/.test(char) ? fontSize : fontSize * 0.55)

    function measure(text, fontSize) {
      let total = 0
      for (const char of String(text)) total += charWidth(char, fontSize)
      return total
    }

    function wrapLabel(label, maxWidth, fontSize) {
      const chars = Array.from(String(label || ''))
      const lines = []
      let current = ''
      let width = 0
      for (const char of chars) {
        const size = charWidth(char, fontSize)
        if (current && width + size > maxWidth) {
          lines.push(current)
          current = ''
          width = 0
        }
        current += char
        width += size
      }
      if (current) lines.push(current)
      if (lines.length <= 2) return lines
      const second = lines[1]
      return [lines[0], `${second.slice(0, Math.max(1, second.length - 1))}…`]
    }

    function autoLayout(nodes, edges) {
      const positions = new Map()
      if (!nodes.length) return positions
      const byId = new Map(nodes.map((node) => [node.id, node]))
      const valid = edges.filter((edge) => byId.has(edge.from) && byId.has(edge.to))

      const succ = new Map(nodes.map((node) => [node.id, []]))
      const pred = new Map(nodes.map((node) => [node.id, []]))
      const indeg = new Map(nodes.map((node) => [node.id, 0]))
      for (const edge of valid) {
        if (edge.from === edge.to) continue
        succ.get(edge.from).push(edge.to)
        pred.get(edge.to).push(edge.from)
        indeg.set(edge.to, indeg.get(edge.to) + 1)
      }

      const layer = new Map(nodes.map((node) => [node.id, 0]))
      const queued = new Set()
      const queue = []
      const push = (id) => {
        if (queued.has(id)) return
        queued.add(id)
        queue.push(id)
      }
      for (const node of nodes) if (indeg.get(node.id) === 0) push(node.id)
      const ordered = []
      while (ordered.length < nodes.length) {
        if (!queue.length) {
          const rest = nodes.find((node) => !queued.has(node.id))
          if (!rest) break
          push(rest.id)
        }
        const id = queue.shift()
        ordered.push(id)
        for (const to of succ.get(id)) {
          if (layer.get(to) < layer.get(id) + 1) layer.set(to, layer.get(id) + 1)
          indeg.set(to, indeg.get(to) - 1)
          if (indeg.get(to) <= 0) push(to)
        }
      }
      for (const node of nodes) if (!queued.has(node.id)) ordered.push(node.id)

      const maxLayer = ordered.reduce((max, id) => Math.max(max, layer.get(id) ?? 0), 0)
      const rows = Array.from({ length: maxLayer + 1 }, () => [])
      for (const id of ordered) rows[layer.get(id) ?? 0].push(id)

      for (let pass = 0; pass < 3; pass++) {
        const position = new Map()
        for (const row of rows) row.forEach((id, index) => position.set(id, index))
        for (let index = 1; index < rows.length; index++) {
          const row = rows[index]
          const score = new Map()
          for (const id of row) {
            const parents = pred.get(id).filter((parent) => (layer.get(parent) ?? 0) < index)
            score.set(
              id,
              parents.length
                ? parents.reduce((sum, parent) => sum + (position.get(parent) ?? 0), 0) / parents.length
                : position.get(id) ?? 0,
            )
          }
          row.sort((a, b) => (score.get(a) - score.get(b)) || ((position.get(a) ?? 0) - (position.get(b) ?? 0)))
          row.forEach((id, i) => position.set(id, i))
        }
      }

      const widths = rows.map((row) => Math.max(NODE_W, row.length * NODE_W + Math.max(0, row.length - 1) * SIBLING_GAP))
      const contentWidth = Math.max(NODE_W, ...widths)
      rows.forEach((row, rowIndex) => {
        const rowWidth = row.length * NODE_W + Math.max(0, row.length - 1) * SIBLING_GAP
        const left = PAD + (contentWidth - rowWidth) / 2
        row.forEach((id, index) => {
          positions.set(id, { x: Math.round(left + index * (NODE_W + SIBLING_GAP)), y: PAD + rowIndex * (NODE_H + LAYER_GAP) })
        })
      })
      return positions
    }

    function bounds(nodes) {
      if (!nodes.length) return { width: 640, height: 420 }
      let maxX = 0
      let maxY = 0
      for (const node of nodes) {
        maxX = Math.max(maxX, (node.x ?? 0) + NODE_W)
        maxY = Math.max(maxY, (node.y ?? 0) + NODE_H)
      }
      return { width: maxX + PAD, height: maxY + PAD }
    }

    function routeEdges(nodes, edges) {
      const placed = new Map(nodes.map((node) => [node.id, node]))
      const routed = []
      edges.forEach((edge, index) => {
        const from = placed.get(edge.from)
        const to = placed.get(edge.to)
        if (!from || !to) return
        const label = edge.label || ''
        const labelWidth = label ? measure(label, 11) : 0
        const item = { ...edge, key: `${edge.from}>${edge.to}#${index}`, labelWidth, anchor: 'start' }

        if (edge.from === edge.to) {
          const x = (from.x ?? 0) + NODE_W
          const y = (from.y ?? 0) + NODE_H / 2
          routed.push({
            ...item,
            path: `M${x} ${y - 9} C${x + 34} ${y - 9}, ${x + 34} ${y + 9}, ${x} ${y + 9}`,
            labelX: x + 40,
            labelY: y + 4,
          })
          return
        }

        const fx = (from.x ?? 0) + NODE_W / 2
        const fy = (from.y ?? 0) + NODE_H
        const tx = (to.x ?? 0) + NODE_W / 2
        const ty = to.y ?? 0

        if (ty > (from.y ?? 0) + NODE_H + 4) {
          const middle = (fy + ty) / 2
          routed.push({
            ...item,
            path: `M${fx} ${fy} C${fx} ${middle}, ${tx} ${middle}, ${tx} ${ty}`,
            labelX: (fx + tx) / 2 + 7,
            labelY: middle + 4,
          })
          return
        }

        if (Math.abs((to.y ?? 0) - (from.y ?? 0)) <= 4 && (to.x ?? 0) > (from.x ?? 0)) {
          const x1 = (from.x ?? 0) + NODE_W
          const y = (from.y ?? 0) + NODE_H / 2
          const x2 = to.x ?? 0
          routed.push({
            ...item,
            path: `M${x1} ${y} C${x1 + 18} ${y}, ${x2 - 18} ${y}, ${x2} ${y}`,
            labelX: (x1 + x2) / 2,
            labelY: y - 8,
            anchor: 'middle',
          })
          return
        }

        const x1 = (from.x ?? 0) + NODE_W
        const y1 = (from.y ?? 0) + NODE_H / 2
        const x2 = (to.x ?? 0) + NODE_W
        const y2 = (to.y ?? 0) + NODE_H / 2
        const lane = Math.max(x1, x2) + 26
        const dir = y2 >= y1 ? 1 : -1
        routed.push({
          ...item,
          path:
            `M${x1} ${y1} H${lane - 10} Q${lane} ${y1} ${lane} ${y1 + dir * 10} ` +
            `V${y2 - dir * 10} Q${lane} ${y2} ${lane - 10} ${y2} H${x2}`,
          labelX: lane + 6,
          labelY: (y1 + y2) / 2 + 4,
        })
      })
      return routed
    }

    const arrowId = (kind) => `fb-arrow-${kind}`

    const CSS = `
.fb-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px}
.fb-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 12px;min-height:38px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.fb-head-main{display:flex;align-items:baseline;gap:8px;min-width:0;flex:1}
.fb-title{margin:0;font-size:13px;font-weight:600;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0;max-width:52%}
.fb-meta{font-size:11px;line-height:1.35;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.fb-meta.pending{color:var(--dsw-alias-state-warn-primary)}
.fb-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}
.fb-btn{height:24px;min-width:24px;padding:0 6px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1;font-family:inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.fb-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.fb-btn:disabled{opacity:.4;cursor:default}
.fb-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.fb-divider{width:1px;height:16px;background:var(--dsw-alias-border-l1);margin:0 2px}
.fb-zoom{display:flex;align-items:center;gap:4px}
.fb-zoom-value{min-width:36px;text-align:center;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fb-state{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;padding:0 2px}
.fb-state.pending{color:var(--dsw-alias-state-warn-primary)}
.fb-head--mini{min-height:22px;padding:2px 8px;gap:6px}
.fb-mini{flex:1;display:flex;align-items:center;gap:8px;min-width:0;height:18px;padding:0 4px;border:none;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;font-family:inherit;cursor:pointer;text-align:left}
.fb-mini:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.fb-mini-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0;max-width:50%}
.fb-mini-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.fb-mini-caret{margin-left:auto;flex-shrink:0}
.fb-chips{display:flex;flex-wrap:wrap;gap:5px;padding:4px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.fb-chip{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:11.5px;font-family:inherit;cursor:pointer;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fb-chip:hover{background:var(--dsw-alias-bg-layer-2)}
.fb-chip.is-active{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2);font-weight:600}
.fb-chip-dot{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-warn-primary);flex-shrink:0}
.fb-banner{padding:6px 12px;font-size:11.5px;color:var(--dsw-alias-state-error-primary);border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.fb-body{display:flex;flex:1;min-height:0}
.fb-canvas{position:relative;flex:1;min-width:0;overflow:hidden;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;background-image:radial-gradient(circle at 1px 1px, var(--dsw-alias-border-l1) 1px, transparent 0);background-size:16px 16px}
.fb-canvas *{user-select:none;-webkit-user-select:none}
.fb-canvas.is-dragging{cursor:grabbing}
.fb-stage{position:absolute;top:0;left:0;transform-origin:0 0;will-change:transform}
.fb-svg{display:block;font-family:inherit}
.fb-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:32px;text-align:center;color:var(--dsw-alias-label-secondary)}
.fb-empty-title{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}
.fb-empty-hint{font-size:12.5px;line-height:1.8;max-width:440px}
.fb-node{cursor:move}
.fb-node-box{fill:var(--dsw-alias-bg-layer-1);stroke:var(--dsw-alias-border-l2);stroke-width:1.4}
.fb-node:hover .fb-node-box{stroke:var(--dsw-alias-brand-primary)}
.fb-node.is-active .fb-node-box{stroke:var(--dsw-alias-brand-primary);stroke-width:2.4}
.fb-node.is-dim{opacity:.32}
.fb-node-label{fill:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:500}
.fb-node-kind{fill:var(--dsw-alias-label-secondary);font-size:10px;letter-spacing:.03em}
.fb-node-group{fill:var(--dsw-alias-brand-primary);font-size:10px;letter-spacing:.03em;opacity:.9}
.fb-node-mark{fill:var(--dsw-alias-brand-primary)}
.fb-port{fill:var(--dsw-alias-bg-base);stroke:var(--dsw-alias-border-l2);stroke-width:1.2;cursor:crosshair}
.fb-node:hover .fb-port{stroke:var(--dsw-alias-brand-primary)}
.fb-port:hover{fill:var(--dsw-alias-brand-primary);stroke:var(--dsw-alias-brand-primary)}
.fb-node--start .fb-node-box{fill:var(--dsw-alias-bg-layer-2);stroke:#52C41A}
.fb-node--end .fb-node-box{fill:var(--dsw-alias-bg-layer-2);stroke:#7F8C8D}
.fb-node--decision .fb-node-box{fill:var(--dsw-alias-bg-layer-1);stroke:#E67E22}
.fb-node--loop .fb-node-box{fill:var(--dsw-alias-bg-layer-1);stroke:#8E44AD}
.fb-node--todo .fb-node-box{stroke:#E67E22;stroke-dasharray:6 4}
.fb-node--error .fb-node-box{stroke:#E74C3C}
.fb-node--function .fb-node-box{stroke:#3498DB}
.fb-node--return .fb-node-box{stroke:#7F8C8D;stroke-dasharray:5 4}
.fb-edge{fill:none;stroke:#95A5A6;stroke-width:1.5}
.fb-edge--branch{stroke:#E67E22}
.fb-edge--loop{stroke:#8E44AD}
.fb-edge--error{stroke:#E74C3C}
.fb-edge--async{stroke:#3498DB;stroke-dasharray:7 4}
.fb-edge.is-active{stroke-width:2.6}
.fb-edge-hit{fill:none;stroke:transparent;stroke-width:16;pointer-events:stroke;cursor:pointer}
.fb-edge-group.is-dim{opacity:.25}
.fb-edge-label{fill:var(--dsw-alias-label-secondary);font-size:11px}
.fb-edge-label-bg{fill:var(--dsw-alias-bg-base);stroke:var(--dsw-alias-border-l1);stroke-width:1}
.fb-arrow{stroke:none}
.fb-arrow--normal{fill:#95A5A6}
.fb-arrow--branch{fill:#E67E22}
.fb-arrow--loop{fill:#8E44AD}
.fb-arrow--error{fill:#E74C3C}
.fb-arrow--async{fill:#3498DB}
.fb-link{fill:none;stroke:var(--dsw-alias-brand-primary);stroke-width:1.6;stroke-dasharray:5 4;pointer-events:none}
.fb-split{width:6px;flex-shrink:0;cursor:col-resize;position:relative;background:transparent}
.fb-split::after{content:'';position:absolute;top:0;bottom:0;left:2px;width:1px;background:var(--dsw-alias-border-l1)}
.fb-split:hover::after,.fb-split.is-active::after{left:1px;width:3px;background:var(--dsw-alias-brand-primary)}
.fb-panel{flex-shrink:0;display:flex;flex-direction:column;gap:8px;padding:10px;overflow:auto;border-left:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.fb-panel-title{margin:0;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);letter-spacing:.04em;text-transform:uppercase}
.fb-field{display:flex;flex-direction:column;gap:3px}
.fb-field > span{font-size:11px;color:var(--dsw-alias-label-secondary)}
.fb-field input,.fb-field select,.fb-field textarea{width:100%;box-sizing:border-box;border-radius:7px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;padding:5px 7px}
.fb-field textarea{min-height:80px;resize:vertical;line-height:1.65}
.fb-field input:focus,.fb-field select:focus,.fb-field textarea:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.fb-hint{font-size:11.5px;line-height:1.7;color:var(--dsw-alias-label-secondary)}
.fb-foot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:4px 12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-secondary)}
.fb-legend{display:flex;flex-wrap:wrap;gap:10px}
.fb-legend span{display:inline-flex;align-items:center;gap:5px}
.fb-legend i{display:inline-block;width:12px;height:0;border-top:2px solid #95A5A6}
.fb-legend i.branch{border-top-color:#E67E22}
.fb-legend i.loop{border-top-color:#8E44AD}
.fb-legend i.exit{border-top-color:#7F8C8D;border-top-style:dashed}
.fb-legend i.error{border-top-color:#E74C3C}
.fb-legend i.todo{border-top-color:#E67E22;border-top-style:dashed}
.fb-hint-bar{margin-left:auto}
`

    const readPref = (key, fallback) => {
      try {
        const raw = window.localStorage.getItem(`dsh-flow-bridge:${key}`)
        return raw === null ? fallback : JSON.parse(raw)
      } catch {
        return fallback
      }
    }

    const writePref = (key, value) => {
      try {
        window.localStorage.setItem(`dsh-flow-bridge:${key}`, JSON.stringify(value))
      } catch {}
    }

    const cloneGraph = (graph) => ({
      title: graph?.title || '',
      summary: graph?.summary || '',
      nodes: (graph?.nodes || []).map((node) => ({ ...node })),
      edges: (graph?.edges || []).map((edge) => ({ ...edge })),
    })

    function materialize(graph) {
      const next = cloneGraph(graph)
      const missing = next.nodes.some((node) => !Number.isFinite(node.x) || !Number.isFinite(node.y))
      if (missing) {
        const positions = autoLayout(next.nodes, next.edges)
        for (const node of next.nodes) {
          const point = positions.get(node.id)
          if (point) {
            node.x = point.x
            node.y = point.y
          } else {
            node.x = PAD
            node.y = PAD
          }
        }
      }
      return next
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        /* ---------------- 状态 ---------------- */

        const listeners = new Set()
        let snapshot = { status: 'loading', error: '', revision: -1, flows: [], latest: null, at: 0, localeTick: 0 }
        const emit = () => {
          for (const listener of [...listeners]) {
            try {
              listener()
            } catch (error) {
              console.error('[flow-bridge] 订阅者异常', error)
            }
          }
        }
        const patch = (next) => {
          snapshot = { ...snapshot, ...next }
          emit()
        }

        try {
          const seeded = window.__FLOW_BRIDGE_STATE__
          if (seeded && Array.isArray(seeded.flows) && seeded.flows.length) {
            snapshot = {
              ...snapshot,
              status: 'ok',
              revision: typeof seeded.revision === 'number' ? seeded.revision : -1,
              flows: seeded.flows,
              latest: seeded.latest ?? null,
              at: Date.now(),
            }
          }
        } catch {}

        let resolvedUrl = null
        const readState = async () => {
          const order = resolvedUrl ? [resolvedUrl, ...API_CANDIDATES.filter((url) => url !== resolvedUrl)] : API_CANDIDATES
          let lastError
          for (const url of order) {
            try {
              const response = await fetch(url, {
                headers: { accept: 'application/json' },
                credentials: 'same-origin',
                cache: 'no-store',
              })
              const type = response.headers.get('content-type') || ''
              if (!response.ok || !type.includes('json')) {
                lastError = new Error(`${url} → HTTP ${response.status}`)
                continue
              }
              const data = await response.json()
              if (!data || typeof data !== 'object' || !Array.isArray(data.flows)) {
                lastError = new Error(`${url} → 不是流程图数据`)
                continue
              }
              resolvedUrl = url
              return data
            } catch (error) {
              lastError = error
            }
          }
          throw lastError ?? new Error('无法连接流程图服务')
        }

        const editUrl = () =>
          resolvedUrl ? resolvedUrl.replace(/\/state$/, '/edit') : '/api/flow-bridge/edit'

        const postEdit = async (body) => {
          try {
            const response = await fetch(editUrl(), {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify(body),
            })
            if (!response.ok) return false
            const data = await response.json()
            const flowId = String(body?.flowId ?? '')
            if (data?.ok && flowId) {
              patch({
                ...(typeof data.revision === 'number' ? { revision: data.revision } : {}),
                flows: snapshot.flows.map((flow) =>
                  flow.id === flowId ? { ...flow, pending: body?.reset ? null : data.pending ?? null } : flow,
                ),
              })
            }
            return Boolean(data?.ok)
          } catch (error) {
            console.error('[flow-bridge] 保存改动失败', error)
            return false
          }
        }

        const refresh = async () => {
          try {
            const data = await readState()
            const flows = Array.isArray(data?.flows) ? data.flows : []
            const revision = typeof data?.revision === 'number' ? data.revision : -1
            if (snapshot.status === 'ok' && revision === snapshot.revision) return
            patch({ status: 'ok', error: '', revision, flows, latest: data?.latest ?? null, at: Date.now() })
          } catch (error) {
            if (snapshot.status !== 'error') patch({ status: 'error', error: error?.message || String(error) })
          }
        }

        ctx.effect(() => {
          let stopped = false
          let timer
          const tick = () => {
            Promise.resolve()
              .then(refresh)
              .catch(() => {})
              .then(() => {
                if (!stopped) timer = setTimeout(tick, POLL_MS)
              })
          }
          tick()
          return () => {
            stopped = true
            if (timer) clearTimeout(timer)
          }
        })

        /* ---------------- 文案 ---------------- */

        let dict = DICTS.zh
        let bound
        const t = (key, ...args) => {
          let value
          if (bound) {
            try {
              const candidate = bound(key)
              if (typeof candidate === 'string' && candidate !== key) value = candidate
            } catch {}
          }
          if (value === undefined) value = dict[key] ?? DICTS.zh[key]
          return typeof value === 'function' ? value(...args) : value ?? key
        }
        const kindName = (kind) => (dict.kinds ?? DICTS.zh.kinds)[kind] ?? kind
        const edgeKindName = (kind) => (dict.edgeKinds ?? DICTS.zh.edgeKinds)[kind] ?? kind

        ctx.effect(() => {
          const locale = ctx.get('locale')
          if (!locale) return
          const disposers = []
          for (const [id, entries] of Object.entries(DICTS)) {
            try {
              const dispose = locale.register(NS, id, entries)
              if (typeof dispose === 'function') disposers.push(dispose)
            } catch (error) {
              console.error('[flow-bridge] 文案注册失败', id, error)
            }
          }
          const sync = () => {
            try {
              const current = locale.getLocale?.()
              const id = current?.id ?? current?.locale ?? ''
              dict = DICTS[id] || (/^zh/i.test(id) ? DICTS.zh : DICTS.en)
              bound = locale.bind?.(NS)
            } catch {}
            patch({ localeTick: snapshot.localeTick + 1 })
          }
          sync()
          const off = ctx.on?.('locale/change', sync)
          return () => {
            if (typeof off === 'function') off()
            for (const dispose of disposers) {
              try {
                dispose()
              } catch {}
            }
          }
        })

        /* ---------------- 页面 ---------------- */

        function FlowView(props) {
          const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
          const [state, setState] = useState(snapshot)
          useEffect(() => {
            const listener = () => setState(snapshot)
            listeners.add(listener)
            return () => listeners.delete(listener)
          }, [])

          const charts = useMemo(
            () =>
              state.flows
                .filter((flow) => flow.sessionId === sessionId)
                .sort((a, b) => (a.revision ?? 0) - (b.revision ?? 0)),
            [state.flows, sessionId],
          )

          const [chartId, setChartId] = useState(null)
          const published = useMemo(() => {
            if (!charts.length) return null
            return charts.find((chart) => chart.id === chartId) || charts[charts.length - 1]
          }, [charts, chartId])

          const [editing, setEditing] = useState(() => (published ? materialize(published.draft ?? published) : null))
          const [selection, setSelection] = useState(null)
          const [view, setView] = useState({ x: PAD, y: PAD, scale: 1 })
          const [dragging, setDragging] = useState(false)
          const [dirty, setDirty] = useState(false)
          const [linking, setLinking] = useState(null)
          const [panelOpen, setPanelOpen] = useState(() => readPref('panel', true) !== false)
          const [panelWidth, setPanelWidth] = useState(() => {
            const saved = Number(readPref('panelWidth', 240))
            return Number.isFinite(saved) ? Math.min(560, Math.max(180, saved)) : 240
          })
          const [splitActive, setSplitActive] = useState(false)
          const [headOpen, setHeadOpen] = useState(() => readPref('head', true) !== false)

          const panelWidthRef = useRef(panelWidth)
          panelWidthRef.current = panelWidth
          const resizeRef = useRef(null)

          const onSplitDown = (event) => {
            event.preventDefault()
            event.stopPropagation()
            resizeRef.current = { x: event.clientX, width: panelWidthRef.current }
            try {
              event.currentTarget.setPointerCapture(event.pointerId)
            } catch {}
            setSplitActive(true)
          }

          const onSplitMove = (event) => {
            const start = resizeRef.current
            if (!start) return
            const next = Math.max(180, Math.min(560, start.width - (event.clientX - start.x)))
            setPanelWidth(next)
          }

          const onSplitUp = (event) => {
            if (!resizeRef.current) return
            resizeRef.current = null
            setSplitActive(false)
            writePref('panelWidth', panelWidthRef.current)
            try {
              event?.currentTarget?.releasePointerCapture?.(event.pointerId)
            } catch {}
          }

          const canvasRef = useRef(null)
          const dragRef = useRef(null)
          const lastDragAt = useRef(0)
          const saveTimer = useRef(null)
          const latestRef = useRef(null)
          const dirtyRef = useRef(false)
          const publishedRevision = useRef(null)

          latestRef.current = editing
          dirtyRef.current = dirty

          // 只有「发布版」变了才重建画布（自己的草稿保存不会打断编辑）
          useEffect(() => {
            if (!published) {
              if (editing) setEditing(null)
              return
            }
            const key = `${published.id}:${published.revision}`
            if (publishedRevision.current === key) return
            publishedRevision.current = key
            setEditing(materialize(published.draft ?? published))
            setSelection(null)
            setDirty(false)
          }, [published?.revision, published?.id])

          const routed = useMemo(
            () => (editing ? routeEdges(editing.nodes, editing.edges) : null),
            [editing],
          )
          const size = useMemo(() => (editing ? bounds(editing.nodes) : { width: 640, height: 420 }), [editing])

          const fit = () => {
            const element = canvasRef.current
            if (!element) return
            const width = element.clientWidth || 800
            const height = element.clientHeight || 600
            const scale = Math.max(MIN_SCALE, Math.min(1, Math.min((width - 32) / size.width, (height - 32) / size.height)))
            setView({
              scale,
              x: Math.max(8, (width - size.width * scale) / 2),
              y: Math.max(8, (height - size.height * scale) / 2),
            })
          }

          useEffect(() => {
            if (editing) fit()
          }, [published?.id, published?.revision, Boolean(editing)])

          useEffect(() => {
            const element = canvasRef.current
            if (!element) return
            const onWheel = (event) => {
              event.preventDefault()
              const rect = element.getBoundingClientRect()
              const px = event.clientX - rect.left
              const py = event.clientY - rect.top
              setView((prev) => {
                const factor = event.deltaY < 0 ? 1.12 : 0.89
                const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor))
                const ratio = scale / prev.scale
                return { scale, x: px - (px - prev.x) * ratio, y: py - (py - prev.y) * ratio }
              })
            }
            element.addEventListener('wheel', onWheel, { passive: false })
            return () => element.removeEventListener('wheel', onWheel)
          }, [])

          const applyEdit = (mutate, options) => {
            setEditing((prev) => {
              if (!prev) return prev
              const next = cloneGraph(prev)
              mutate(next)
              latestRef.current = next
              return next
            })
            setDirty(true)
            if (options?.save !== false) scheduleSave()
          }

          const scheduleSave = () => {
            if (saveTimer.current) clearTimeout(saveTimer.current)
            saveTimer.current = setTimeout(() => {
              const graph = latestRef.current
              if (!graph || !sessionId || !published?.id) return
              Promise.resolve(
                postEdit({ sessionId, flowId: published.id, graph, baseRevision: published.revision ?? 0 }),
              ).then((ok) => {
                if (ok) setDirty(false)
              })
            }, 600)
          }

          // 卸载前把没存完的改动补一次
          useEffect(
            () => () => {
              if (saveTimer.current) clearTimeout(saveTimer.current)
              const graph = latestRef.current
              if (!graph || !dirtyRef.current || !sessionId || !published?.id) return
              postEdit({ sessionId, flowId: published.id, graph, baseRevision: published.revision ?? 0 })
            },
            [sessionId],
          )

          const toGraphPoint = (event) => {
            const element = canvasRef.current
            if (!element) return { x: 0, y: 0 }
            const rect = element.getBoundingClientRect()
            return {
              x: (event.clientX - rect.left - view.x) / view.scale,
              y: (event.clientY - rect.top - view.y) / view.scale,
            }
          }

          const nodeAt = (point) => {
            const nodes = latestRef.current?.nodes ?? []
            for (let index = nodes.length - 1; index >= 0; index -= 1) {
              const node = nodes[index]
              if (
                point.x >= (node.x ?? 0) &&
                point.x <= (node.x ?? 0) + NODE_W &&
                point.y >= (node.y ?? 0) &&
                point.y <= (node.y ?? 0) + NODE_H
              ) {
                return node
              }
            }
            return null
          }

          const onPointerDown = (event) => {
            if (event.button !== 0 && event.button !== 1) return
            const element = event.currentTarget
            if (event.button === 1) event.preventDefault()
            try {
              element.setPointerCapture(event.pointerId)
            } catch {}
            try {
              const currentSelection = window.getSelection?.()
              if (currentSelection && currentSelection.rangeCount) currentSelection.removeAllRanges()
            } catch {}

            const target = event.target
            const portEl = target.closest?.('[data-port]')
            const nodeEl = target.closest?.('[data-node]')
            const edgeEl = target.closest?.('[data-edge]')

            if (portEl) {
              const from = portEl.getAttribute('data-port')
              const point = toGraphPoint(event)
              dragRef.current = { mode: 'link', from }
              setLinking({ from, x: point.x, y: point.y })
              return
            }
            if (nodeEl) {
              const id = nodeEl.getAttribute('data-node')
              const node = (latestRef.current?.nodes ?? []).find((item) => item.id === id)
              if (!node) return
              setSelection({ type: 'node', id })
              dragRef.current = {
                mode: 'node',
                id,
                startX: event.clientX,
                startY: event.clientY,
                ox: node.x ?? 0,
                oy: node.y ?? 0,
                moved: false,
              }
              return
            }
            if (edgeEl) {
              setSelection({ type: 'edge', key: edgeEl.getAttribute('data-edge') })
              dragRef.current = null
              return
            }
            setSelection(null)
            dragRef.current = { mode: 'pan', x: event.clientX, y: event.clientY, ox: view.x, oy: view.y, moved: false }
          }

          const onPointerMove = (event) => {
            const drag = dragRef.current
            if (!drag) return

            if (drag.mode === 'pan') {
              const dx = event.clientX - drag.x
              const dy = event.clientY - drag.y
              if (!drag.moved && Math.abs(dx) + Math.abs(dy) <= 3) return
              if (!drag.moved) {
                drag.moved = true
                setDragging(true)
              }
              lastDragAt.current = Date.now()
              setView((prev) => ({ ...prev, x: drag.ox + dx, y: drag.oy + dy }))
              return
            }

            if (drag.mode === 'node') {
              const dx = (event.clientX - drag.startX) / view.scale
              const dy = (event.clientY - drag.startY) / view.scale
              if (!drag.moved && Math.abs(dx) + Math.abs(dy) <= 2) return
              drag.moved = true
              lastDragAt.current = Date.now()
              setEditing((prev) => {
                if (!prev) return prev
                const next = cloneGraph(prev)
                const node = next.nodes.find((item) => item.id === drag.id)
                if (node) {
                  node.x = Math.max(0, Math.round(drag.ox + dx))
                  node.y = Math.max(0, Math.round(drag.oy + dy))
                }
                latestRef.current = next
                return next
              })
              setDirty(true)
              return
            }

            if (drag.mode === 'link') {
              const point = toGraphPoint(event)
              setLinking({ from: drag.from, x: point.x, y: point.y })
            }
          }

          const onPointerUp = (event) => {
            const drag = dragRef.current
            dragRef.current = null
            setDragging(false)
            try {
              event?.currentTarget?.releasePointerCapture?.(event.pointerId)
            } catch {}

            if (!drag) return
            if (drag.mode === 'node' && drag.moved) {
              lastDragAt.current = Date.now()
              scheduleSave()
            }
            if (drag.mode === 'link') {
              const point = toGraphPoint(event)
              const target = nodeAt(point)
              setLinking(null)
              if (target && target.id !== drag.from) {
                const startIndex = editing.edges.length
                applyEdit((next) => {
                  if (next.edges.some((edge) => edge.from === drag.from && edge.to === target.id)) return
                  next.edges.push({ from: drag.from, to: target.id, label: '', kind: 'normal' })
                })
                setSelection({ type: 'edge', key: `${drag.from}>${target.id}#${startIndex}` })
              }
            }
          }

          const selectedNode = useMemo(() => {
            if (!editing || selection?.type !== 'node') return null
            return editing.nodes.find((node) => node.id === selection.id) ?? null
          }, [editing, selection])

          const selectedEdge = useMemo(() => {
            if (!editing || selection?.type !== 'edge') return null
            const edges = editing.edges
            const match = /#(\d+)$/.exec(selection.key || '')
            const index = match ? Number(match[1]) : -1
            return index >= 0 && edges[index] ? { edge: edges[index], index } : null
          }, [editing, selection])

          const removeNode = (id) => {
            applyEdit((next) => {
              next.nodes = next.nodes.filter((node) => node.id !== id)
              next.edges = next.edges.filter((edge) => edge.from !== id && edge.to !== id)
            })
            setSelection(null)
          }

          const removeEdge = (index) => {
            applyEdit((next) => {
              next.edges.splice(index, 1)
            })
            setSelection(null)
          }

          useEffect(() => {
            const onKey = (event) => {
              if (!editing || !selection) return
              const tag = event.target?.tagName
              if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) return
              if (event.key !== 'Delete' && event.key !== 'Backspace') return
              event.preventDefault()
              if (selection.type === 'node') removeNode(selection.id)
              if (selection.type === 'edge') {
                const match = /#(\d+)$/.exec(selection.key || '')
                if (match) removeEdge(Number(match[1]))
              }
            }
            window.addEventListener('keydown', onKey)
            return () => window.removeEventListener('keydown', onKey)
          }, [editing, selection])

          const addNode = () => {
            const id = `n${Date.now().toString(36).slice(-5)}`
            const anchor = selectedNode
            const node = {
              id,
              label: t('newLabel'),
              kind: 'process',
              group: selectedNode?.group || '',
              detail: '',
              x: anchor ? (anchor.x ?? 0) + 24 : PAD + 40,
              y: anchor ? (anchor.y ?? 0) + NODE_H + LAYER_GAP : PAD + 40,
            }
            applyEdit((next) => {
              next.nodes.push(node)
            })
            setSelection({ type: 'node', id })
          }

          const relayout = () => {
            applyEdit((next) => {
              const positions = autoLayout(next.nodes, next.edges)
              for (const node of next.nodes) {
                const point = positions.get(node.id)
                if (point) {
                  node.x = point.x
                  node.y = point.y
                }
              }
            })
            setTimeout(fit, 0)
          }

          const discard = () => {
            if (!published) return
            setEditing(materialize(published))
            setSelection(null)
            setDirty(false)
            latestRef.current = null
            if (saveTimer.current) clearTimeout(saveTimer.current)
            Promise.resolve(postEdit({ sessionId, flowId: published.id, reset: true })).then(() => refresh())
          }

          const zoomBy = (factor) => {
            const element = canvasRef.current
            const width = element?.clientWidth || 800
            const height = element?.clientHeight || 600
            setView((prev) => {
              const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, prev.scale * factor))
              const ratio = scale / prev.scale
              const cx = width / 2
              const cy = height / 2
              return { scale, x: cx - (cx - prev.x) * ratio, y: cy - (cy - prev.y) * ratio }
            })
          }

          const neighbours = useMemo(() => {
            const set = new Set()
            if (!editing || selection?.type !== 'node') return set
            for (const edge of editing.edges) {
              if (edge.from === selection.id) set.add(edge.to)
              if (edge.to === selection.id) set.add(edge.from)
            }
            set.add(selection.id)
            return set
          }, [editing, selection])

          const renderNode = (node) => {
            const active = selection?.type === 'node' && selection.id === node.id
            const dim = Boolean(selection) && selection.type === 'node' && !neighbours.has(node.id)
            const pill = node.kind === 'start' || node.kind === 'end'
            const lines = wrapLabel(node.label || node.id, NODE_W - 24, 12.5)
            return h(
              'g',
              {
                key: node.id,
                'data-node': node.id,
                className: ['fb-node', `fb-node--${node.kind}`, active ? 'is-active' : '', dim ? 'is-dim' : '']
                  .filter(Boolean)
                  .join(' '),
                transform: `translate(${node.x ?? 0},${node.y ?? 0})`,
              },
              h('title', null, node.label),
              node.kind !== 'process' ? h('text', { className: 'fb-node-kind', x: 2, y: -6 }, kindName(node.kind)) : null,
              node.group ? h('text', { className: 'fb-node-group', x: NODE_W, y: -6, textAnchor: 'end' }, node.group) : null,
              h('rect', { className: 'fb-node-box', x: 0, y: 0, width: NODE_W, height: NODE_H, rx: pill ? NODE_H / 2 : 10 }),
              lines.map((line, index) =>
                h(
                  'text',
                  {
                    key: index,
                    className: 'fb-node-label',
                    x: NODE_W / 2,
                    y: lines.length === 1 ? NODE_H / 2 + 4.5 : NODE_H / 2 - 2 + index * 16,
                    textAnchor: 'middle',
                  },
                  line,
                ),
              ),
              node.detail ? h('circle', { className: 'fb-node-mark', cx: NODE_W - 10, cy: 10, r: 2.6 }) : null,
              h('circle', { 'data-port': node.id, className: 'fb-port', cx: NODE_W / 2, cy: NODE_H + 9, r: 5 }),
            )
          }

          const renderEdge = (edge) => {
            const active = selection?.type === 'edge' && selection.key === edge.key
            const related = !selection || selection.type !== 'node' || edge.from === selection.id || edge.to === selection.id
            return h(
              'g',
              { key: edge.key, 'data-edge': edge.key, className: related ? 'fb-edge-group' : 'fb-edge-group is-dim' },
              h('path', { className: 'fb-edge-hit', d: edge.path }),
              h('path', {
                className: `fb-edge fb-edge--${edge.kind}${active ? ' is-active' : ''}`,
                d: edge.path,
                markerEnd: `url(#${arrowId(edge.kind)})`,
              }),
              edge.label
                ? h(
                    'g',
                    null,
                    h('rect', {
                      className: 'fb-edge-label-bg',
                      x: edge.anchor === 'middle' ? edge.labelX - edge.labelWidth / 2 - 4 : edge.labelX - 3,
                      y: edge.labelY - 12,
                      width: edge.labelWidth + 8,
                      height: 15,
                      rx: 4,
                    }),
                    h(
                      'text',
                      {
                        className: 'fb-edge-label',
                        x: edge.labelX,
                        y: edge.labelY,
                        textAnchor: edge.anchor === 'middle' ? 'middle' : 'start',
                      },
                      edge.label,
                    ),
                  )
                : null,
            )
          }

          const pending = published?.pending ?? null
          const meta = [
            editing ? t('nodeCount', editing.nodes.length) : '',
            pending ? t('pending', pending.lines) : '',
            dirty ? t('syncing') : '',
          ]
            .filter(Boolean)
            .join(' · ')

          const toggleHead = () => {
            const next = !headOpen
            setHeadOpen(next)
            writePref('head', next)
          }

          const header = headOpen
            ? h(
                'header',
                { className: 'fb-head' },
                h(
                  'div',
                  { className: 'fb-head-main' },
                  h(
                    'h1',
                    { className: 'fb-title', title: editing?.title || published?.title || '' },
                    editing?.title || published?.title || t('title'),
                  ),
                  meta ? h('span', { className: pending ? 'fb-meta pending' : 'fb-meta' }, meta) : null,
                ),
                h(
                  'div',
                  { className: 'fb-actions' },
                  h('button', { className: 'fb-btn', title: t('addNode'), onClick: addNode, disabled: !editing }, '＋'),
                  h('button', { className: 'fb-btn', title: t('relayout'), onClick: relayout, disabled: !editing }, '⇅'),
                  h('button', { className: 'fb-btn danger', title: t('reset'), onClick: discard, disabled: !published }, '↺'),
                  h('button', { className: 'fb-btn', title: t('refresh'), onClick: () => refresh() }, '⟳'),
                  h('span', { className: 'fb-divider' }),
                  h(
                    'div',
                    { className: 'fb-zoom' },
                    h('button', { className: 'fb-btn', onClick: () => zoomBy(0.9), title: '−' }, '−'),
                    h('span', { className: 'fb-zoom-value' }, `${Math.round(view.scale * 100)}%`),
                    h('button', { className: 'fb-btn', onClick: () => zoomBy(1.12), title: '+' }, '+'),
                    h('button', { className: 'fb-btn', onClick: fit, title: t('fit') }, '⤢'),
                  ),
                  h('span', { className: 'fb-divider' }),
                  h(
                    'button',
                    {
                      className: 'fb-btn',
                      title: panelOpen ? t('hidePanel') : t('showPanel'),
                      onClick: () => {
                        const next = !panelOpen
                        setPanelOpen(next)
                        writePref('panel', next)
                      },
                    },
                    panelOpen ? '▤' : '◫',
                  ),
                  h('button', { className: 'fb-btn', title: t('collapseHeader'), onClick: toggleHead }, '▴'),
                ),
              )
            : h(
                'header',
                { className: 'fb-head fb-head--mini' },
                h(
                  'button',
                  { className: 'fb-mini', title: t('expandHeader'), onClick: toggleHead },
                  h('span', { className: 'fb-mini-title' }, editing?.title || published?.title || t('title')),
                  meta ? h('span', { className: 'fb-mini-meta' }, meta) : null,
                  h('span', { className: 'fb-mini-caret' }, '▾'),
                ),
              )

          const chips =
            charts.length > 1
              ? h(
                  'div',
                  { className: 'fb-chips' },
                  charts.map((chart) =>
                    h(
                      'button',
                      {
                        key: chart.id,
                        className: `fb-chip${chart.id === published?.id ? ' is-active' : ''}`,
                        onClick: () => {
                          setChartId(chart.id)
                          setSelection(null)
                        },
                        title: chart.summary || chart.title,
                      },
                      chart.title || t('title'),
                      chart.pending ? h('i', { className: 'fb-chip-dot' }) : null,
                    ),
                  ),
                )
              : null

          const banner =
            state.status === 'error'
              ? h('div', { className: 'fb-banner' }, `${t('offline')}${state.error ? ` （${state.error}）` : ''}`)
              : null

          if (!editing) {
            return h(
              'div',
              { className: 'fb-root' },
              h('style', null, CSS),
              header,
              chips,
              banner,
              h(
                'div',
                { className: 'fb-empty' },
                h('div', { className: 'fb-empty-title' }, state.status === 'loading' ? t('loading') : t('emptyTitle')),
                state.status === 'loading' ? null : h('div', { className: 'fb-empty-hint' }, t('emptyHint')),
              ),
            )
          }

          const field = (label, control) => h('label', { className: 'fb-field' }, h('span', null, label), control)

          const panel = h(
            'aside',
            { className: 'fb-panel', style: { width: `${panelWidth}px` } },
            selectedNode
              ? h(
                  React.Fragment,
                  null,
                  h('h2', { className: 'fb-panel-title' }, t('panelNode')),
                  field(
                    t('name'),
                    h('input', {
                      value: selectedNode.label,
                      onChange: (event) => {
                        const value = event.target.value
                        applyEdit((next) => {
                          const node = next.nodes.find((item) => item.id === selectedNode.id)
                          if (node) node.label = value
                        })
                      },
                    }),
                  ),
                  field(
                    t('kind'),
                    h(
                      'select',
                      {
                        value: selectedNode.kind,
                        onChange: (event) => {
                          const value = event.target.value
                          applyEdit((next) => {
                            const node = next.nodes.find((item) => item.id === selectedNode.id)
                            if (node) node.kind = value
                          })
                        },
                      },
                      KINDS.map((kind) => h('option', { key: kind, value: kind }, kindName(kind))),
                    ),
                  ),
                  field(
                    t('group'),
                    h('input', {
                      value: selectedNode.group || '',
                      onChange: (event) => {
                        const value = event.target.value
                        applyEdit((next) => {
                          const node = next.nodes.find((item) => item.id === selectedNode.id)
                          if (node) node.group = value
                        })
                      },
                    }),
                  ),
                  field(
                    t('detail'),
                    h('textarea', {
                      value: selectedNode.detail || '',
                      onChange: (event) => {
                        const value = event.target.value
                        applyEdit((next) => {
                          const node = next.nodes.find((item) => item.id === selectedNode.id)
                          if (node) node.detail = value
                        })
                      },
                    }),
                  ),
                  h(
                    'button',
                    { className: 'fb-btn danger', onClick: () => removeNode(selectedNode.id) },
                    t('deleteNode'),
                  ),
                )
              : selectedEdge
                ? h(
                    React.Fragment,
                    null,
                    h('h2', { className: 'fb-panel-title' }, t('panelEdge')),
                    field(
                      t('edgeLabel'),
                      h('input', {
                        value: selectedEdge.edge.label || '',
                        onChange: (event) => {
                          const value = event.target.value
                          const index = selectedEdge.index
                          applyEdit((next) => {
                            if (next.edges[index]) next.edges[index].label = value
                          })
                        },
                      }),
                    ),
                    field(
                      t('edgeKind'),
                      h(
                        'select',
                        {
                          value: selectedEdge.edge.kind,
                          onChange: (event) => {
                            const value = event.target.value
                            const index = selectedEdge.index
                            applyEdit((next) => {
                              if (next.edges[index]) next.edges[index].kind = value
                            })
                          },
                        },
                        EDGE_KINDS.map((kind) => h('option', { key: kind, value: kind }, edgeKindName(kind))),
                      ),
                    ),
                    h('div', { className: 'fb-hint' }, `${selectedEdge.edge.from} → ${selectedEdge.edge.to}`),
                    h('button', { className: 'fb-btn danger', onClick: () => removeEdge(selectedEdge.index) }, t('deleteEdge')),
                  )
                : h(
                    React.Fragment,
                    null,
                    h('h2', { className: 'fb-panel-title' }, t('panelGraph')),
                    field(
                      t('graphTitle'),
                      h('input', {
                        value: editing.title,
                        onChange: (event) => {
                          const value = event.target.value
                          applyEdit((next) => {
                            next.title = value
                          })
                        },
                      }),
                    ),
                    field(
                      t('graphSummary'),
                      h('textarea', {
                        value: editing.summary,
                        onChange: (event) => {
                          const value = event.target.value
                          applyEdit((next) => {
                            next.summary = value
                          })
                        },
                      }),
                    ),
                    h('div', { className: 'fb-hint' }, t('hintIdle')),
                  ),
          )

          const linkPreview = linking
            ? (() => {
                const from = editing.nodes.find((node) => node.id === linking.from)
                if (!from) return null
                const x1 = (from.x ?? 0) + NODE_W / 2
                const y1 = (from.y ?? 0) + NODE_H + 9
                return h('path', { className: 'fb-link', d: `M${x1} ${y1} L${linking.x} ${linking.y}` })
              })()
            : null

          return h(
            'div',
            { className: 'fb-root' },
            h('style', null, CSS),
            header,
            chips,
            banner,
            h(
              'div',
              { className: 'fb-body' },
              h(
                'div',
                {
                  className: dragging ? 'fb-canvas is-dragging' : 'fb-canvas',
                  ref: canvasRef,
                  onPointerDown,
                  onPointerMove,
                  onPointerUp,
                  onPointerCancel: onPointerUp,
                  onLostPointerCapture: onPointerUp,
                  onDragStart: (event) => event.preventDefault(),
                },
                h(
                  'div',
                  {
                    className: 'fb-stage',
                    style: { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` },
                  },
                  h(
                    'svg',
                    {
                      className: 'fb-svg',
                      width: size.width,
                      height: size.height,
                      viewBox: `0 0 ${size.width} ${size.height}`,
                    },
                    h(
                      'defs',
                      null,
                      EDGE_KINDS.map((kind) =>
                        h(
                          'marker',
                          {
                            key: kind,
                            id: arrowId(kind),
                            viewBox: '0 0 10 10',
                            refX: 9,
                            refY: 5,
                            markerWidth: 7,
                            markerHeight: 7,
                            orient: 'auto-start-reverse',
                          },
                          h('path', { className: `fb-arrow fb-arrow--${kind}`, d: 'M0 0.5 L9.5 5 L0 9.5 z' }),
                        ),
                      ),
                    ),
                    (routed || []).map(renderEdge),
                    editing.nodes.map(renderNode),
                    linkPreview,
                  ),
                ),
              ),
              panelOpen
                ? h('div', {
                    key: 'split',
                    className: splitActive ? 'fb-split is-active' : 'fb-split',
                    role: 'separator',
                    'aria-orientation': 'vertical',
                    title: t('hidePanel'),
                    onPointerDown: onSplitDown,
                    onPointerMove: onSplitMove,
                    onPointerUp: onSplitUp,
                    onPointerCancel: onSplitUp,
                    onLostPointerCapture: onSplitUp,
                  })
                : null,
              panelOpen ? panel : null,
            ),
            h(
              'div',
              { className: 'fb-foot' },
              h(
                'div',
                { className: 'fb-legend' },
                h('span', null, h('i', null), t('legend')),
                h('span', null, h('i', { className: 'branch' }), t('legendBranch')),
                h('span', null, h('i', { className: 'loop' }), t('legendLoop')),
                h('span', null, h('i', { className: 'exit' }), t('legendExit')),
                h('span', null, h('i', { className: 'error' }), t('legendError')),
                h('span', null, h('i', { className: 'todo' }), t('legendTodo')),
              ),
              h('span', { className: 'fb-hint-bar' }, t('dragHint')),
            ),
          )
        }

        ctx.slots.inject('conversation.view', () =>
          ctx.slots.register(
            { name: 'conversation.view', id: VIEW_ID, order: 20, label: () => t('viewLabel') },
            FlowView,
          ),
        )
      },
    }
  },
})
