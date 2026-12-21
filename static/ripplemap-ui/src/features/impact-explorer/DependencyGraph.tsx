import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import type { EntityType, ImpactAnalysis, ImpactEdge, ImpactNode } from '../../types';

interface DependencyGraphProps {
  analysis: ImpactAnalysis;
  selectedNodeId: string | null;
  selectedEdgeId?: string | null;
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
  issue: { fill: '#192626', stroke: '#65CFCB', badge: 'ISSUE' },
  project: { fill: '#1A2429', stroke: '#78B6E8', badge: 'PROJECT' },
  team: { fill: '#172924', stroke: '#57C5A0', badge: 'TEAM' },
  user: { fill: '#182628', stroke: '#70BFC8', badge: 'OWNER' },
  confluence_page: { fill: '#192721', stroke: '#63C294', badge: 'DOC' },
  pull_request: { fill: '#22262A', stroke: '#9BA8A1', badge: 'PR' },
  component: { fill: '#1E2826', stroke: '#8BA8A0', badge: 'COMPONENT' },
  service: { fill: '#16282A', stroke: '#65CFCB', badge: 'SERVICE' },
  goal: { fill: '#2A2319', stroke: '#E7AC68', badge: 'GOAL' },
};

function riskAccent(level: ImpactNode['riskLevel']): string {
  if (level === 'Critical') return '#EF766E';
  if (level === 'High') return '#E77D69';
  if (level === 'Medium') return '#E7AC68';
  return '#57C5A0';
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
  onSelectNode,
  onSelectEdge,
}) => {
  const [positions, setPositions] = useState<Record<string, Point>>(() =>
    computeInitialPositions(analysis)
  );
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [searchTerm, setSearchTerm] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'verified' | 'inferred'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'issues' | 'org' | 'artifacts'>('all');
  const [relFilter, setRelFilter] = useState<'all' | 'blocking' | 'dependencies' | 'context'>('all');
  const [hoveredNode, setHoveredNode] = useState<ImpactNode | null>(null);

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

  const visibleNodes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return analysis.nodes.filter((n) => {
      if (n.id === rootId) return true;
      if (relConnectedIds && !relConnectedIds.has(n.id)) return false;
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
  }, [analysis.nodes, relConnectedIds, rootId, searchTerm, tierFilter, typeFilter]);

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
    }
    return set;
  }, [selectedEdgeId, selectedNodeId, visibleEdges]);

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
          <Search size={13} color="#9BA8A1" />
          <input
            type="text"
            aria-label="Search dependency graph nodes"
            placeholder="Filter nodes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#F1F0E9',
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
          <span className="rm-mono" style={{ fontSize: 11, minWidth: 34, textAlign: 'center', color: '#CBD3CE' }}>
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
            <stop offset="0%" stopColor="rgba(87, 197, 160, 0.11)" />
            <stop offset="55%" stopColor="rgba(101, 207, 203, 0.035)" />
            <stop offset="100%" stopColor="rgba(13, 21, 20, 0)" />
          </radialGradient>
          <pattern id="rm-grid" width="36" height="36" patternUnits="userSpaceOnUse">
            <path d="M 36 0 L 0 0 0 36" fill="none" stroke="rgba(241,240,233,0.038)" strokeWidth="1" />
          </pattern>
          <filter id="rm-edge-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="rm-node-glow" x="-25%" y="-25%" width="150%" height="150%">
            <feGaussianBlur stdDeviation="5" result="blur" />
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
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#65CFCB" />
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
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#EF766E" />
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
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#E7AC68" />
          </marker>
        </defs>

        <rect width={VIEW_W} height={VIEW_H} fill="url(#rm-grid)" />
        <rect width={VIEW_W} height={VIEW_H} fill="url(#rm-canvas-bloom)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Concentric Ripple Propagation Field centered on root issue */}
          <g pointerEvents="none" opacity={0.56}>
            <ellipse
              cx={rootPos.x}
              cy={rootPos.y}
              rx={118}
              ry={88}
              fill="none"
              stroke="rgba(87, 197, 160, 0.16)"
              strokeWidth={0.9}
            />
            <ellipse
              cx={rootPos.x}
              cy={rootPos.y}
              rx={225}
              ry={168}
              fill="none"
              stroke="rgba(101, 207, 203, 0.24)"
              strokeWidth={1.1}
              strokeDasharray="3 6"
            />
            <ellipse
              cx={rootPos.x}
              cy={rootPos.y}
              rx={388}
              ry={268}
              fill="none"
              stroke="rgba(160, 172, 166, 0.15)"
              strokeWidth={1}
              strokeDasharray="2 8"
            />
          </g>

          {visibleEdges.map((edge: ImpactEdge, idx: number) => {
            const p1 = positions[edge.source];
            const p2 = positions[edge.target];
            if (!p1 || !p2) return null;

            const isEdgeSelected = selectedEdgeId === edge.id;
            const isHighlighted =
              isEdgeSelected ||
              !connectedToSelection ||
              (connectedToSelection.has(edge.source) && connectedToSelection.has(edge.target));
            const isHypothetical = Boolean(edge.isHypothetical);
            const isInferred = !edge.verified || edge.tier === 'inferred';
            const isBlocking = edge.relationship === 'BLOCKS' || edge.relationship === 'IS_BLOCKED_BY';
            const shouldFlow = isEdgeSelected || (isBlocking && isHighlighted) || (selectedNodeId !== null && isHighlighted);

            const { d, midX, midY } = computeEdgeCurve(p1, p2, idx);

            const strokeColor = isEdgeSelected
              ? '#F1F0E9'
              : isHypothetical
                ? '#99AEEB'
                : isInferred
                  ? '#E7AC68'
                  : isBlocking
                    ? '#EF766E'
                    : '#65CFCB';

            return (
              <g
                key={edge.id}
                opacity={isHighlighted ? 0.96 : 0.16}
                style={{ cursor: onSelectEdge ? 'pointer' : 'default', transition: 'opacity 160ms ease' }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEdge?.(edge);
                }}
              >
                {/* Soft glowing halo on blocking/selected curved edges */}
                {(isEdgeSelected || (isBlocking && isHighlighted)) && (
                  <path
                    d={d}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isEdgeSelected ? 4.5 : 3.2}
                    strokeOpacity={0.28}
                    filter="url(#rm-edge-glow)"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isEdgeSelected ? 2.4 : isBlocking ? 1.9 : 1.35}
                  strokeDasharray={isHypothetical ? '5 4' : isInferred ? '6 4' : undefined}
                  markerEnd={
                    isInferred
                      ? 'url(#rm-arrow-inferred)'
                      : isBlocking
                        ? 'url(#rm-arrow-blocking)'
                        : 'url(#rm-arrow-verified)'
                  }
                />
                {/* Subtle propagation flow pulse along highlighted/blocking relationships */}
                {shouldFlow && (
                  <path
                    d={d}
                    fill="none"
                    stroke={isBlocking ? '#FFD0CB' : '#D9FBF6'}
                    strokeWidth={isEdgeSelected ? 1.8 : 1.25}
                    strokeOpacity={isEdgeSelected ? 0.85 : 0.65}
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
                  fill={isEdgeSelected ? 'rgba(87, 197, 160, 0.28)' : 'rgba(13, 21, 20, 0.92)'}
                  stroke={isEdgeSelected ? '#57C5A0' : 'rgba(255, 255, 255, 0.14)'}
                  strokeWidth={0.75}
                />
                <text
                  x={midX}
                  y={midY + 3.2}
                  textAnchor="middle"
                  fill={isEdgeSelected ? '#F1F0E9' : isInferred ? '#E7AC68' : isBlocking ? '#F5A59F' : '#CBD3CE'}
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
              ? '#F1F0E9'
              : node.simulationStatus === 'hypothetical'
                ? '#99AEEB'
                : node.simulationStatus === 'elevated' || node.simulationStatus === 'newly_exposed'
                  ? '#E7AC68'
                  : isRoot
                    ? '#57C5A0'
                    : isHighRisk
                      ? accentColor
                      : palette.stroke;

            return (
              <g
                key={node.id}
                transform={`translate(${pt.x - w / 2}, ${pt.y - h / 2})`}
                opacity={isHighlighted ? 1 : 0.2}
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
                {/* Atmospheric glow ring for root, selected, or critical/high nodes */}
                {(isSelected || isRoot || (isHighRisk && isHighlighted)) && (
                  <rect
                    x={-4}
                    y={-4}
                    width={w + 8}
                    height={h + 8}
                    rx={rx + 4}
                    fill="none"
                    stroke={isSelected ? '#57C5A0' : isRoot ? '#57C5A0' : accentColor}
                    strokeWidth={isSelected ? 1.8 : 1.1}
                    strokeOpacity={isSelected ? 0.85 : isRoot ? 0.45 : 0.34}
                    filter="url(#rm-node-glow)"
                  />
                )}

                {/* Translucent dark glass node body */}
                <rect
                  width={w}
                  height={h}
                  rx={rx}
                  fill={node.simulationStatus === 'hypothetical' ? 'rgba(32, 40, 62, 0.88)' : palette.fill}
                  fillOpacity={0.92}
                  stroke={borderStroke}
                  strokeWidth={isSelected ? 1.9 : isRoot ? 1.8 : 1.15}
                  strokeDasharray={!node.verified ? '5 3' : undefined}
                />

                {/* Top specular glass highlight */}
                <line
                  x1={rx}
                  y1={0.8}
                  x2={w - rx}
                  y2={0.8}
                  stroke="rgba(255, 255, 255, 0.22)"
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
                    stroke="rgba(101, 207, 203, 0.22)"
                    strokeWidth={0.8}
                    pointerEvents="none"
                  />
                )}
                {node.entityType === 'confluence_page' && (
                  <path
                    d={`M ${w - 14} 0 L ${w} 14 L ${w - 14} 14 Z`}
                    fill="rgba(99, 194, 148, 0.25)"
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
                    strokeOpacity={0.35}
                    strokeWidth={1.1}
                    pointerEvents="none"
                  />
                )}

                <circle cx={14} cy={14} r={3.2} fill={accentColor} />
                <text
                  x={22}
                  y={17}
                  fill={node.simulationStatus === 'hypothetical' ? '#C5CEE8' : '#9BA8A1'}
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
                  fill="#F1F0E9"
                  fontSize="12.5"
                  fontWeight="500"
                  fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                >
                  {node.key.length > 20 ? node.key.slice(0, 19) + '…' : node.key}
                </text>
                <text
                  x={14}
                  y={h - 7}
                  fill="#A0ACA6"
                  fontSize="10"
                  fontFamily="'Public Sans', ui-sans-serif, system-ui, sans-serif"
                >
                  {(node.ownerName || node.relationshipToRoot || '').slice(0, 24)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="rm-graph-legend">
        <span style={{ color: '#65CFCB' }}>— Observed link</span>
        <span style={{ color: '#E7AC68' }}>- - Inferred</span>
        <span style={{ color: '#EF766E' }}>— Blocking</span>
        <span style={{ color: '#99AEEB' }}>- - Hypothetical</span>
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
              stroke="rgba(101, 207, 203, 0.28)"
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
              fill={isRoot ? '#57C5A0' : riskAccent(node.riskLevel)}
              fillOpacity={selectedNodeId === node.id ? 1 : 0.85}
            />
          );
        })}
        <rect
          x={viewportWorld.x}
          y={viewportWorld.y}
          width={viewportWorld.w}
          height={viewportWorld.h}
          fill="rgba(87, 197, 160, 0.08)"
          stroke="rgba(241, 240, 233, 0.55)"
          strokeWidth={5}
          rx={8}
        />
      </svg>

      {hoveredNode && (
        <div className="rm-graph-tooltip">
          <div className="rm-mono" style={{ fontWeight: 700, marginBottom: 3 }}>
            {hoveredNode.key} ({hoveredNode.entityType.replace('_', ' ')})
          </div>
          <div style={{ color: '#CBD3CE', marginBottom: 4 }}>{hoveredNode.impactExplanation}</div>
          <div className="rm-mono" style={{ fontSize: 10.5, color: '#9BA8A1' }}>
            {hoveredNode.sourceSystem} · {hoveredNode.verified ? 'Observed' : 'Inferred'} ·{' '}
            {hoveredNode.ownerName || 'Owner unknown'}
          </div>
        </div>
      )}
    </div>
  );
};
