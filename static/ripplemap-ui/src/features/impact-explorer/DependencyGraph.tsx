import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import type { EntityType, ImpactAnalysis, ImpactEdge, ImpactNode } from '../../types';

interface DependencyGraphProps {
  analysis: ImpactAnalysis;
  selectedNodeId: string | null;
  selectedEdgeId?: string | null;
  externalHopFilter?: 'all' | 'direct' | 'indirect';
  externalTierFilter?: 'all' | 'verified' | 'inferred';
  onTierFilterChange?: (tier: 'all' | 'verified' | 'inferred') => void;
  onSelectNode: (node: ImpactNode) => void;
  onSelectEdge?: (edge: ImpactEdge) => void;
}

interface Point {
  x: number;
  y: number;
}

const VIEW_W = 1040;
const VIEW_H = 640;

const ENTITY_STYLE: Record<EntityType, { fill: string; stroke: string; badge: string }> = {
  issue: { fill: '#223530', stroke: '#72A894', badge: 'ISSUE' },
  project: { fill: '#213138', stroke: '#729BBA', badge: 'PROJECT' },
  team: { fill: '#22362F', stroke: '#72A894', badge: 'TEAM' },
  user: { fill: '#223434', stroke: '#76A8A0', badge: 'OWNER' },
  confluence_page: { fill: '#24352E', stroke: '#86B69C', badge: 'DOC' },
  pull_request: { fill: '#283533', stroke: '#9BB0A5', badge: 'PR' },
  component: { fill: '#253532', stroke: '#7FA8A0', badge: 'COMPONENT' },
  service: { fill: '#1F3331', stroke: '#76A8A0', badge: 'SERVICE' },
  goal: { fill: '#312E23', stroke: '#D6A968', badge: 'GOAL' },
};

function riskAccent(level: ImpactNode['riskLevel']): string {
  if (level === 'Critical') return '#C77968';
  if (level === 'High') return '#D18B70';
  if (level === 'Medium') return '#D6A968';
  return '#72A894';
}

function computeHopDistances(analysis: ImpactAnalysis, rootId: string): Map<string, number> {
  const adj = new Map<string, string[]>();
  for (const e of analysis.edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  }
  const dist = new Map<string, number>([[rootId, 0]]);
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const d = dist.get(curr)!;
    for (const next of adj.get(curr) || []) {
      if (!dist.has(next)) {
        dist.set(next, d + 1);
        queue.push(next);
      }
    }
  }
  return dist;
}

function computeShortestPathEdgeIds(
  analysis: ImpactAnalysis,
  rootId: string,
  targetId: string | null
): Set<string> {
  const edgeIds = new Set<string>();
  if (!targetId || targetId === rootId) return edgeIds;

  const adj = new Map<string, Array<{ nextId: string; edgeId: string }>>();
  for (const e of analysis.edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push({ nextId: e.target, edgeId: e.id });
    adj.get(e.target)!.push({ nextId: e.source, edgeId: e.id });
  }

  const visited = new Set<string>([rootId]);
  const parent = new Map<string, { prevId: string; edgeId: string }>();
  const queue: string[] = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === targetId) break;
    for (const neighbor of adj.get(curr) || []) {
      if (!visited.has(neighbor.nextId)) {
        visited.add(neighbor.nextId);
        parent.set(neighbor.nextId, { prevId: curr, edgeId: neighbor.edgeId });
        queue.push(neighbor.nextId);
      }
    }
  }
  if (!visited.has(targetId)) return edgeIds;
  let cursor: string | undefined = targetId;
  while (cursor && cursor !== rootId) {
    const p = parent.get(cursor);
    if (!p) break;
    edgeIds.add(p.edgeId);
    cursor = p.prevId;
  }
  return edgeIds;
}

function computeInitialPositions(analysis: ImpactAnalysis): Record<string, Point> {
  const positions: Record<string, Point> = {};
  const cx = 520;
  const cy = 320;
  const rootId = `issue:${analysis.rootIssue.key}`;
  positions[rootId] = { x: cx, y: cy };

  const others = analysis.nodes.filter((n) => n.id !== rootId);
  const direct = others.filter((n) => n.tier === 'direct');
  const outer = others.filter((n) => n.tier !== 'direct');

  direct.forEach((node, idx) => {
    const angle = (idx / Math.max(1, direct.length)) * Math.PI * 2 - Math.PI / 2;
    positions[node.id] = {
      x: cx + Math.cos(angle) * 225,
      y: cy + Math.sin(angle) * 168,
    };
  });

  outer.forEach((node, idx) => {
    const angle = (idx / Math.max(1, outer.length)) * Math.PI * 2 - Math.PI / 3;
    positions[node.id] = {
      x: cx + Math.cos(angle) * 388,
      y: cy + Math.sin(angle) * 268,
    };
  });

  return positions;
}

function computeEdgeCurve(p1: Point, p2: Point, curveIndex: number): { d: string; midX: number; midY: number } {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  // Deterministic gentle arc so edges feel organic and never overlap rigidly
  const direction = curveIndex % 2 === 0 ? 1 : -1;
  const magnitude = Math.min(48, Math.max(16, dist * 0.11));
  const cx = (p1.x + p2.x) / 2 + nx * magnitude * direction;
  const cy = (p1.y + p2.y) / 2 + ny * magnitude * direction;

  // Quadratic bezier midpoint at t = 0.5
  const midX = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
  const midY = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;

  return {
    d: `M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`,
    midX,
    midY,
  };
}

export const DependencyGraph: React.FC<DependencyGraphProps> = ({
  analysis,
  selectedNodeId,
  selectedEdgeId = null,
  externalHopFilter = 'all',
  externalTierFilter,
  onTierFilterChange,
  onSelectNode,
  onSelectEdge,
}) => {
  const [positions, setPositions] = useState<Record<string, Point>>(() =>
    computeInitialPositions(analysis)
  );
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [searchTerm, setSearchTerm] = useState('');
  const [internalTierFilter, setInternalTierFilter] = useState<'all' | 'verified' | 'inferred'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'issues' | 'org' | 'artifacts'>('all');
  const [relFilter, setRelFilter] = useState<'all' | 'blocking' | 'dependencies' | 'context'>('all');
  const [hoveredNode, setHoveredNode] = useState<ImpactNode | null>(null);

  const tierFilter = externalTierFilter ?? internalTierFilter;
  const setTierFilter = (next: 'all' | 'verified' | 'inferred') => {
    setInternalTierFilter(next);
    onTierFilterChange?.(next);
  };

  const dragState = useRef<{
    kind: 'node' | 'pan' | null;
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({ kind: null, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });

  useEffect(() => {
    setPositions(computeInitialPositions(analysis));
    setZoom(0.92);
    setPan({ x: 0, y: 0 });
  }, [analysis.analysisId]);

  const rootId = `issue:${analysis.rootIssue.key}`;
  const rootPos = positions[rootId] || { x: 520, y: 320 };

  const filteredEdgesByRel = useMemo(() => {
    return analysis.edges.filter((e) => {
      if (relFilter === 'blocking') {
        return e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY';
      }
      if (relFilter === 'dependencies') {
        return ['BLOCKS', 'IS_BLOCKED_BY', 'DEPENDS_ON', 'RELATES_TO', 'PARENT_OF', 'CHILD_OF'].includes(
          e.relationship
        );
      }
      if (relFilter === 'context') {
        return ['DOCUMENTS', 'BELONGS_TO', 'CONNECTED_TO', 'ASSIGNED_TO', 'OWNED_BY'].includes(
          e.relationship
        );
      }
      return true;
    });
  }, [analysis.edges, relFilter]);

  const relConnectedIds = useMemo(() => {
    if (relFilter === 'all') return null;
    const set = new Set<string>([rootId]);
    for (const e of filteredEdgesByRel) {
      set.add(e.source);
      set.add(e.target);
    }
    return set;
  }, [filteredEdgesByRel, relFilter, rootId]);

  const hopDistances = useMemo(
    () => computeHopDistances(analysis, rootId),
    [analysis, rootId]
  );

  const pathEdgeIds = useMemo(
    () => computeShortestPathEdgeIds(analysis, rootId, selectedEdgeId ? null : selectedNodeId),
    [analysis, rootId, selectedEdgeId, selectedNodeId]
  );

  const visibleNodes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return analysis.nodes.filter((n) => {
      if (n.id === rootId) return true;
      if (relConnectedIds && !relConnectedIds.has(n.id)) return false;
      if (externalHopFilter === 'direct') {
        const d = hopDistances.get(n.id);
        const isDirect = d !== undefined ? d === 1 : n.tier === 'direct';
        if (!isDirect) return false;
      } else if (externalHopFilter === 'indirect') {
        const d = hopDistances.get(n.id);
        const isIndirect = d !== undefined ? d >= 2 : n.tier !== 'direct';
        if (!isIndirect) return false;
      }
      if (tierFilter === 'verified' && !n.verified) return false;
      if (tierFilter === 'inferred' && n.tier !== 'inferred') return false;
      if (typeFilter === 'issues' && n.entityType !== 'issue') return false;
      if (typeFilter === 'org' && !['team', 'project', 'user', 'goal'].includes(n.entityType)) {
        return false;
      }
      if (
        typeFilter === 'artifacts' &&
        !['confluence_page', 'pull_request', 'component', 'service'].includes(n.entityType)
      ) {
        return false;
      }
      if (q) {
        const hay = `${n.key} ${n.label} ${n.ownerName || ''} ${n.teamName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [analysis.nodes, externalHopFilter, hopDistances, relConnectedIds, rootId, searchTerm, tierFilter, typeFilter]);

  const visibleNodeIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () =>
      filteredEdgesByRel.filter(
        (e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target)
      ),
    [filteredEdgesByRel, visibleNodeIds]
  );

  const connectedToSelection = useMemo(() => {
    if (selectedEdgeId) {
      const edge = visibleEdges.find((e) => e.id === selectedEdgeId);
      if (edge) return new Set<string>([edge.source, edge.target]);
    }
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    for (const e of visibleEdges) {
      if (e.source === selectedNodeId) set.add(e.target);
      if (e.target === selectedNodeId) set.add(e.source);
      if (pathEdgeIds.has(e.id)) {
        set.add(e.source);
        set.add(e.target);
      }
    }
    return set;
  }, [pathEdgeIds, selectedEdgeId, selectedNodeId, visibleEdges]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = dragState.current;
    if (!st.kind) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) st.moved = true;

    if (st.kind === 'pan') {
      setPan({ x: st.origX + dx, y: st.origY + dy });
    } else if (st.kind === 'node' && st.nodeId) {
      const nid = st.nodeId;
      setPositions((prev) => ({
        ...prev,
        [nid]: { x: st.origX + dx / zoom, y: st.origY + dy / zoom },
      }));
    }
  };

  const handlePointerUp = () => {
    dragState.current.kind = null;
  };

  const fitToScreen = () => {
    const pts = visibleNodes.map((n) => positions[n.id]).filter(Boolean);
    if (pts.length === 0) return;
    const minX = Math.min(...pts.map((p) => p.x)) - 110;
    const maxX = Math.max(...pts.map((p) => p.x)) + 110;
    const minY = Math.min(...pts.map((p) => p.y)) - 60;
    const maxY = Math.max(...pts.map((p) => p.y)) + 60;
    const spanX = Math.max(200, maxX - minX);
    const spanY = Math.max(200, maxY - minY);
    const nextZoom = Math.max(0.55, Math.min(1.4, Math.min(1000 / spanX, 600 / spanY)));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: VIEW_W / 2 - midX * nextZoom, y: VIEW_H / 2 - midY * nextZoom });
  };

  const resetLayout = () => {
    setPositions(computeInitialPositions(analysis));
    setZoom(0.92);
    setPan({ x: 0, y: 0 });
  };

  // Minimap coordinate bounds derived purely from real positioned nodes
  const minimapBounds = useMemo(() => {
    const pts = visibleNodes.map((n) => positions[n.id]).filter(Boolean);
    if (pts.length === 0) {
      return { minX: 0, maxX: VIEW_W, minY: 0, maxY: VIEW_H, spanX: VIEW_W, spanY: VIEW_H };
    }
    const minX = Math.min(40, ...pts.map((p) => p.x - 110));
    const maxX = Math.max(VIEW_W - 40, ...pts.map((p) => p.x + 110));
    const minY = Math.min(30, ...pts.map((p) => p.y - 70));
    const maxY = Math.max(VIEW_H - 30, ...pts.map((p) => p.y + 70));
    return { minX, maxX, minY, maxY, spanX: maxX - minX || VIEW_W, spanY: maxY - minY || VIEW_H };
  }, [positions, visibleNodes]);

  const viewportWorld = {
    x: -pan.x / zoom,
    y: -pan.y / zoom,
    w: VIEW_W / zoom,
    h: VIEW_H / zoom,
  };

  const handleMinimapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    const worldX = minimapBounds.minX + rx * minimapBounds.spanX;
    const worldY = minimapBounds.minY + ry * minimapBounds.spanY;
    setPan({
      x: VIEW_W / 2 - worldX * zoom,
      y: VIEW_H / 2 - worldY * zoom,
    });
  };

  return (
    <div className="rm-graph-wrap">
      <div className="rm-graph-toolbar" style={{ flexWrap: 'wrap' }}>
        <div className="rm-graph-toolbar-group" style={{ flexWrap: 'wrap' }}>
          <Search size={13} color="#B8C9BE" />
          <input
            type="text"
            aria-label="Search dependency graph nodes"
            placeholder="Filter nodes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#F2F1E9',
              outline: 'none',
              width: 108,
              fontSize: 12,
            }}
          />
          <select
            aria-label="Filter by relationship"
            className="rm-graph-control-select"
            value={relFilter}
            onChange={(e) => setRelFilter(e.target.value as typeof relFilter)}
          >
            <option value="all">All relationships</option>
            <option value="blocking">Blocking only</option>
            <option value="dependencies">Issue dependencies</option>
            <option value="context">Teams / docs / org</option>
          </select>
          <select
            aria-label="Filter by entity type"
            className="rm-graph-control-select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
          >
            <option value="all">All types</option>
            <option value="issues">Jira issues</option>
            <option value="org">Teams / projects / goals</option>
            <option value="artifacts">Docs / PRs / services</option>
          </select>
          <select
            aria-label="Filter by verification tier"
            className="rm-graph-control-select"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}
          >
            <option value="all">Observed + inferred</option>
            <option value="verified">Observed only</option>
            <option value="inferred">Inferred only</option>
          </select>
        </div>

        <div className="rm-graph-toolbar-group">
          <button
            type="button"
            className="rm-graph-control-btn"
            onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn size={13} />
          </button>
          <span className="rm-mono" style={{ fontSize: 11, minWidth: 34, textAlign: 'center', color: '#B8C9BE' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="rm-graph-control-btn"
            onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut size={13} />
          </button>
          <button
            type="button"
            className="rm-graph-control-btn"
            onClick={fitToScreen}
            title="Fit to screen"
            aria-label="Fit graph to screen"
          >
            <Maximize2 size={13} />
          </button>
          <button
            type="button"
            className="rm-graph-control-btn"
            onClick={resetLayout}
            title="Reset layout"
            aria-label="Reset graph layout"
          >
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        style={{ display: 'block', cursor: 'grab', userSelect: 'none' }}
        onPointerDown={(e) => {
          dragState.current = {
            kind: 'pan',
            startX: e.clientX,
            startY: e.clientY,
            origX: pan.x,
            origY: pan.y,
            moved: false,
          };
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          setZoom((z) => Math.max(0.45, Math.min(2.1, Number((z + delta).toFixed(2)))));
        }}
      >
        <defs>
          <radialGradient id="rm-canvas-bloom" cx="50%" cy="50%" r="58%">
            <stop offset="0%" stopColor="rgba(114, 168, 148, 0.16)" />
            <stop offset="52%" stopColor="rgba(118, 168, 160, 0.05)" />
            <stop offset="100%" stopColor="rgba(28, 43, 40, 0)" />
          </radialGradient>
          <pattern id="rm-grid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M 36 0 L 0 0 0 36" fill="none" stroke="rgba(184,201,190,0.055)" strokeWidth="1" />
          </pattern>
          <filter id="rm-edge-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="rm-node-glow" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="4.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <marker
            id="rm-arrow-verified"
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#76A8A0" />
          </marker>
          <marker
            id="rm-arrow-blocking"
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#C77968" />
          </marker>
          <marker
            id="rm-arrow-inferred"
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#D6A968" />
          </marker>
        </defs>

        <rect width={VIEW_W} height={VIEW_H} fill="url(#rm-grid)" />
        <rect width={VIEW_W} height={VIEW_H} fill="url(#rm-canvas-bloom)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Concentric Ripple Propagation Field centered on root issue */}
          <g pointerEvents="none" opacity={0.72}>
            <ellipse
              cx={rootPos.x}
              cy={rootPos.y}
              rx={118}
              ry={88}
              fill="none"
              stroke="rgba(114, 168, 148, 0.24)"
              strokeWidth={0.95}
            />
            <ellipse
              cx={rootPos.x}
              cy={rootPos.y}
              rx={225}
              ry={168}
              fill="none"
              stroke="rgba(118, 168, 160, 0.3)"
              strokeWidth={1.1}
              strokeDasharray="3 6"
            />
            <ellipse
              cx={rootPos.x}
              cy={rootPos.y}
              rx={388}
              ry={268}
              fill="none"
              stroke="rgba(184, 201, 190, 0.16)"
              strokeWidth={1}
              strokeDasharray="2 8"
            />
          </g>

          {visibleEdges.map((edge: ImpactEdge, idx: number) => {
            const p1 = positions[edge.source];
            const p2 = positions[edge.target];
            if (!p1 || !p2) return null;

            const isEdgeSelected = selectedEdgeId === edge.id;
            const isOnPath = pathEdgeIds.has(edge.id);
            const isHighlighted =
              isEdgeSelected ||
              isOnPath ||
              !connectedToSelection ||
              (connectedToSelection.has(edge.source) && connectedToSelection.has(edge.target));
            const isHypothetical = Boolean(edge.isHypothetical);
            const isInferred = !edge.verified || edge.tier === 'inferred';
            const isBlocking = edge.relationship === 'BLOCKS' || edge.relationship === 'IS_BLOCKED_BY';
            const shouldFlow =
              isEdgeSelected || isOnPath || (isBlocking && isHighlighted) || (selectedNodeId !== null && isHighlighted);

            const { d, midX, midY } = computeEdgeCurve(p1, p2, idx);

            const strokeColor = isEdgeSelected
              ? '#F2F1E9'
              : isOnPath
                ? '#72A894'
                : isHypothetical
                  ? '#729BBA'
                  : isInferred
                    ? '#D6A968'
                    : isBlocking
                      ? '#C77968'
                      : '#76A8A0';

            return (
              <g
                key={edge.id}
                opacity={isHighlighted ? 0.96 : 0.18}
                style={{ cursor: onSelectEdge ? 'pointer' : 'default', transition: 'opacity 160ms ease' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEdge?.(edge);
                }}
              >
                {/* Soft subtle halo on blocking/path/selected curved edges */}
                {(isEdgeSelected || isOnPath || (isBlocking && isHighlighted)) && (
                  <path
                    d={d}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isEdgeSelected || isOnPath ? 4.4 : 3.2}
                    strokeOpacity={isOnPath ? 0.3 : 0.26}
                    filter="url(#rm-edge-glow)"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isEdgeSelected || isOnPath ? 2.4 : isBlocking ? 1.9 : 1.35}
                  strokeDasharray={isHypothetical ? '5 4' : isInferred ? '6 4' : undefined}
                  markerEnd={
                    isInferred
                      ? 'url(#rm-arrow-inferred)'
                      : isBlocking
                        ? 'url(#rm-arrow-blocking)'
                        : 'url(#rm-arrow-verified)'
                  }
                />
                {/* Propagation flow pulse along BFS shortest path / highlighted edges */}
                {shouldFlow && (
                  <path
                    d={d}
                    fill="none"
                    stroke={isBlocking ? '#F5CCC3' : isOnPath ? '#D8EFE5' : '#D5ECE8'}
                    strokeWidth={isEdgeSelected || isOnPath ? 1.85 : 1.2}
                    strokeOpacity={isEdgeSelected || isOnPath ? 0.9 : 0.65}
                    strokeDasharray="4 10"
                    className="rm-edge-flow"
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={midX - 50}
                  y={midY - 8.5}
                  width={100}
                  height={17}
                  rx={4}
                  fill={
                    isEdgeSelected || isOnPath
                      ? 'rgba(114, 168, 148, 0.26)'
                      : 'rgba(28, 43, 40, 0.92)'
                  }
                  stroke={isEdgeSelected || isOnPath ? '#72A894' : 'rgba(184, 201, 190, 0.22)'}
                  strokeWidth={0.85}
                />
                <text
                  x={midX}
                  y={midY + 3.2}
                  textAnchor="middle"
                  fill={
                    isEdgeSelected || isOnPath
                      ? '#F2F1E9'
                      : isInferred
                        ? '#E5C38A'
                        : isBlocking
                          ? '#EFA99A'
                          : '#B8C9BE'
                  }
                  fontSize="9"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                >
                  {edge.label.length > 16 ? edge.label.slice(0, 15) + '…' : edge.label}
                </text>
              </g>
            );
          })}

          {visibleNodes.map((node) => {
            const pt = positions[node.id];
            if (!pt) return null;
            const isRoot = node.id === rootId;
            const isSelected = selectedNodeId === node.id;
            const isHighlighted = !connectedToSelection || connectedToSelection.has(node.id);
            const isHighRisk = node.riskLevel === 'Critical' || node.riskLevel === 'High';
            const palette = ENTITY_STYLE[node.entityType] || ENTITY_STYLE.issue;
            const w = isRoot ? 208 : 174;
            const h = isRoot ? 64 : 54;
            const rx =
              node.entityType === 'team' || node.entityType === 'user'
                ? 22
                : node.entityType === 'confluence_page'
                  ? 4
                  : node.entityType === 'service'
                    ? 10
                    : 7;

            const accentColor = riskAccent(node.riskLevel);
            const borderStroke = isSelected
              ? '#F2F1E9'
              : node.simulationStatus === 'hypothetical'
                ? '#729BBA'
                : node.simulationStatus === 'elevated' || node.simulationStatus === 'newly_exposed'
                  ? '#D6A968'
                  : isRoot
                    ? '#72A894'
                    : isHighRisk
                      ? accentColor
                      : palette.stroke;

            return (
              <g
                key={node.id}
                transform={`translate(${pt.x - w / 2}, ${pt.y - h / 2})`}
                opacity={isHighlighted ? 1 : 0.24}
                style={{ cursor: 'pointer', transition: 'opacity 160ms ease' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragState.current = {
                    kind: 'node',
                    nodeId: node.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: pt.x,
                    origY: pt.y,
                    moved: false,
                  };
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!dragState.current.moved) onSelectNode(node);
                }}
                onMouseEnter={() => setHoveredNode(node)}
                onMouseLeave={() => setHoveredNode((curr) => (curr?.id === node.id ? null : curr))}
              >
                {/* Soft illumination ring for root, selected, or critical/high nodes */}
                {(isSelected || isRoot || (isHighRisk && isHighlighted)) && (
                  <rect
                    x={-4}
                    y={-4}
                    width={w + 8}
                    height={h + 8}
                    rx={rx + 4}
                    fill="none"
                    stroke={isSelected ? '#72A894' : isRoot ? '#72A894' : accentColor}
                    strokeWidth={isSelected ? 1.8 : 1.15}
                    strokeOpacity={isSelected ? 0.72 : isRoot ? 0.44 : 0.34}
                    filter="url(#rm-node-glow)"
                  />
                )}

                {/* Deep forest / moss graphite node body */}
                <rect
                  width={w}
                  height={h}
                  rx={rx}
                  fill={node.simulationStatus === 'hypothetical' ? '#243440' : palette.fill}
                  fillOpacity={0.94}
                  stroke={borderStroke}
                  strokeWidth={isSelected ? 1.9 : isRoot ? 1.75 : 1.15}
                  strokeDasharray={!node.verified ? '5 3' : undefined}
                />

                {/* Subtle top edge highlight */}
                <line
                  x1={rx}
                  y1={0.9}
                  x2={w - rx}
                  y2={0.9}
                  stroke="rgba(242, 241, 233, 0.2)"
                  strokeWidth={0.9}
                  pointerEvents="none"
                />

                {/* Distinct entity type geometry marker */}
                {node.entityType === 'service' && (
                  <rect
                    x={4}
                    y={4}
                    width={w - 8}
                    height={h - 8}
                    rx={Math.max(2, rx - 3)}
                    fill="none"
                    stroke="rgba(118, 168, 160, 0.3)"
                    strokeWidth={0.85}
                    pointerEvents="none"
                  />
                )}
                {node.entityType === 'confluence_page' && (
                  <path
                    d={`M ${w - 14} 0 L ${w} 14 L ${w - 14} 14 Z`}
                    fill="rgba(114, 168, 148, 0.28)"
                    pointerEvents="none"
                  />
                )}
                {(node.entityType === 'project' || node.entityType === 'goal') && (
                  <circle
                    cx={w - 13}
                    cy={h - 13}
                    r={6.5}
                    fill="none"
                    stroke={palette.stroke}
                    strokeOpacity={0.42}
                    strokeWidth={1.1}
                    pointerEvents="none"
                  />
                )}

                <circle cx={14} cy={14} r={3.2} fill={accentColor} />
                <text
                  x={22}
                  y={17}
                  fill={node.simulationStatus === 'hypothetical' ? '#B9D0E2' : '#B8C9BE'}
                  fontSize="8.6"
                  fontWeight="500"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                >
                  {palette.badge}
                  {node.simulationStatus === 'hypothetical'
                    ? ' · HYPOTHETICAL'
                    : !node.verified
                      ? ' · INFERRED'
                      : node.simulationStatus === 'elevated'
                        ? ' · ELEVATED'
                        : ''}
                </text>
                <text
                  x={w - 12}
                  y={17}
                  textAnchor="end"
                  fill={accentColor}
                  fontSize="9.5"
                  fontWeight="600"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                >
                  {node.riskScore}
                </text>
                <text
                  x={14}
                  y={35}
                  fill="#F2F1E9"
                  fontSize="12.5"
                  fontWeight="500"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                >
                  {node.key.length > 20 ? node.key.slice(0, 19) + '…' : node.key}
                </text>
                <text
                  x={14}
                  y={h - 7}
                  fill="#B8C9BE"
                  fontSize="10"
                  fontFamily="'Manrope', ui-sans-serif, system-ui, sans-serif"
                >
                  {(node.ownerName || node.relationshipToRoot || '').slice(0, 24)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="rm-graph-legend">
        <span style={{ color: '#94C4BC' }}>— Observed link</span>
        <span style={{ color: '#E5C38A' }}>- - Inferred</span>
        <span style={{ color: '#EAA394' }}>— Blocking</span>
        <span style={{ color: '#9FC0D8' }}>- - Hypothetical</span>
        <span>Click node or edge to inspect</span>
      </div>

      {/* Interactive Observatory Minimap */}
      <svg
        className="rm-graph-minimap"
        viewBox={`${minimapBounds.minX} ${minimapBounds.minY} ${minimapBounds.spanX} ${minimapBounds.spanY}`}
        preserveAspectRatio="xMidYMid meet"
        onClick={handleMinimapClick}
        role="img"
        aria-label="Dependency graph minimap — click to re-center viewport"
        style={{ cursor: 'crosshair' }}
      >
        {visibleEdges.map((edge) => {
          const p1 = positions[edge.source];
          const p2 = positions[edge.target];
          if (!p1 || !p2) return null;
          return (
            <line
              key={`mini-e-${edge.id}`}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke="rgba(118, 168, 160, 0.38)"
              strokeWidth={3.5}
            />
          );
        })}
        {visibleNodes.map((node) => {
          const pt = positions[node.id];
          if (!pt) return null;
          const isRoot = node.id === rootId;
          return (
            <circle
              key={`mini-n-${node.id}`}
              cx={pt.x}
              cy={pt.y}
              r={isRoot ? 20 : 12}
              fill={isRoot ? '#72A894' : riskAccent(node.riskLevel)}
              fillOpacity={selectedNodeId === node.id ? 1 : 0.88}
            />
          );
        })}
        <rect
          x={viewportWorld.x}
          y={viewportWorld.y}
          width={viewportWorld.w}
          height={viewportWorld.h}
          fill="rgba(114, 168, 148, 0.12)"
          stroke="rgba(242, 241, 233, 0.58)"
          strokeWidth={5}
          rx={8}
        />
      </svg>

      {hoveredNode && (
        <div className="rm-graph-tooltip">
          <div className="rm-mono" style={{ fontWeight: 700, marginBottom: 3, color: '#F2F1E9' }}>
            {hoveredNode.key} ({hoveredNode.entityType.replace('_', ' ')})
          </div>
          <div style={{ color: '#D4DFD8', marginBottom: 4 }}>{hoveredNode.impactExplanation}</div>
          <div className="rm-mono" style={{ fontSize: 10.5, color: '#B8C9BE' }}>
            {hoveredNode.sourceSystem} · {hoveredNode.verified ? 'Observed' : 'Inferred'} ·{' '}
            {hoveredNode.ownerName || 'Owner unknown'}
          </div>
        </div>
      )}
    </div>
  );
};
