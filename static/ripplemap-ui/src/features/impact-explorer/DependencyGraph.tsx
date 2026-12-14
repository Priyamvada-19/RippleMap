import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import type { EntityType, ImpactAnalysis, ImpactEdge, ImpactNode } from '../../types';

interface DependencyGraphProps {
  analysis: ImpactAnalysis;
  selectedNodeId: string | null;
  onSelectNode: (node: ImpactNode) => void;
}

interface Point {
  x: number;
  y: number;
}

const ENTITY_STYLE: Record<EntityType, { fill: string; stroke: string; badge: string }> = {
  issue: { fill: '#17263D', stroke: '#579DFF', badge: 'ISSUE' },
  project: { fill: '#142640', stroke: '#388BFF', badge: 'PROJECT' },
  team: { fill: '#16283D', stroke: '#22C55E', badge: 'TEAM' },
  user: { fill: '#122B39', stroke: '#0EA5E9', badge: 'PERSON' },
  confluence_page: { fill: '#112E28', stroke: '#1F845A', badge: 'DOC' },
  pull_request: { fill: '#22263A', stroke: '#94A3B8', badge: 'PR' },
  component: { fill: '#1E2633', stroke: '#8590A2', badge: 'COMPONENT' },
  service: { fill: '#14293B', stroke: '#38BDF8', badge: 'SERVICE' },
  goal: { fill: '#2E2212', stroke: '#E2A83B', badge: 'GOAL' },
};

function riskAccent(level: ImpactNode['riskLevel']): string {
  if (level === 'Critical') return '#C9372C';
  if (level === 'High') return '#E56910';
  if (level === 'Medium') return '#F5CD47';
  return '#1F845A';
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
      x: cx + Math.cos(angle) * 230,
      y: cy + Math.sin(angle) * 175,
    };
  });

  outer.forEach((node, idx) => {
    const angle = (idx / Math.max(1, outer.length)) * Math.PI * 2 - Math.PI / 3;
    positions[node.id] = {
      x: cx + Math.cos(angle) * 390,
      y: cy + Math.sin(angle) * 275,
    };
  });

  return positions;
}

export const DependencyGraph: React.FC<DependencyGraphProps> = ({
  analysis,
  selectedNodeId,
  onSelectNode,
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
    if (!selectedNodeId) return null;
    const set = new Set<string>([selectedNodeId]);
    for (const e of visibleEdges) {
      if (e.source === selectedNodeId) set.add(e.target);
      if (e.target === selectedNodeId) set.add(e.source);
    }
    return set;
  }, [selectedNodeId, visibleEdges]);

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
    setPan({ x: 520 - midX * nextZoom, y: 320 - midY * nextZoom });
  };

  const resetLayout = () => {
    setPositions(computeInitialPositions(analysis));
    setZoom(0.92);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="rm-graph-wrap">
      <div className="rm-graph-toolbar" style={{ flexWrap: 'wrap' }}>
        <div className="rm-graph-toolbar-group" style={{ flexWrap: 'wrap' }}>
          <Search size={13} color="#9FADBC" />
          <input
            type="text"
            aria-label="Search dependency graph nodes"
            placeholder="Filter nodes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#FFFFFF',
              outline: 'none',
              width: 105,
              fontSize: 12,
            }}
          />
          <select
            aria-label="Filter by relationship"
            value={relFilter}
            onChange={(e) => setRelFilter(e.target.value as typeof relFilter)}
            style={{
              background: '#17263D',
              color: '#F4F5F7',
              border: '1px solid #2C3E5D',
              borderRadius: 4,
              padding: '3px 6px',
              fontSize: 11.5,
            }}
          >
            <option value="all">All Relationships</option>
            <option value="blocking">Blocking Only</option>
            <option value="dependencies">Issue Dependencies</option>
            <option value="context">Teams / Docs / Org</option>
          </select>
          <select
            aria-label="Filter by entity type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            style={{
              background: '#17263D',
              color: '#F4F5F7',
              border: '1px solid #2C3E5D',
              borderRadius: 4,
              padding: '3px 6px',
              fontSize: 11.5,
            }}
          >
            <option value="all">All Entity Types</option>
            <option value="issues">Jira Issues</option>
            <option value="org">Teams / Projects / Goals</option>
            <option value="artifacts">Docs / PRs / Services</option>
          </select>
          <select
            aria-label="Filter by verification tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}
            style={{
              background: '#17263D',
              color: '#F4F5F7',
              border: '1px solid #2C3E5D',
              borderRadius: 4,
              padding: '3px 6px',
              fontSize: 11.5,
            }}
          >
            <option value="all">Verified + Inferred</option>
            <option value="verified">Verified Only</option>
            <option value="inferred">Inferred Only</option>
          </select>
        </div>

        <div className="rm-graph-toolbar-group">
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            style={{ background: '#17263D', color: '#F4F5F7', borderColor: '#2C3E5D' }}
            onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn size={13} />
          </button>
          <span style={{ fontSize: 11, minWidth: 34, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            style={{ background: '#17263D', color: '#F4F5F7', borderColor: '#2C3E5D' }}
            onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut size={13} />
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            style={{ background: '#17263D', color: '#F4F5F7', borderColor: '#2C3E5D' }}
            onClick={fitToScreen}
            title="Fit to screen"
            aria-label="Fit graph to screen"
          >
            <Maximize2 size={13} />
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            style={{ background: '#17263D', color: '#F4F5F7', borderColor: '#2C3E5D' }}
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
        viewBox="0 0 1040 640"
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
          <pattern id="rm-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(159,173,188,0.07)" strokeWidth="1" />
          </pattern>
          <marker
            id="rm-arrow-verified"
            viewBox="0 0 10 10"
            refX="10"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#738496" />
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
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#E2A83B" />
          </marker>
        </defs>

        <rect width="1040" height="640" fill="url(#rm-grid)" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {visibleEdges.map((edge: ImpactEdge) => {
            const p1 = positions[edge.source];
            const p2 = positions[edge.target];
            if (!p1 || !p2) return null;

            const isHighlighted =
              !connectedToSelection ||
              (connectedToSelection.has(edge.source) && connectedToSelection.has(edge.target));
            const isHypothetical = Boolean(edge.isHypothetical);
            const isInferred = !edge.verified || edge.tier === 'inferred';
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;

            return (
              <g key={edge.id} opacity={isHighlighted ? 0.95 : 0.18}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={
                    isHypothetical
                      ? '#C084FC'
                      : isInferred
                        ? '#E2A83B'
                        : edge.relationship === 'BLOCKS' || edge.relationship === 'IS_BLOCKED_BY'
                          ? '#E34935'
                          : '#738496'
                  }
                  strokeWidth={edge.relationship === 'BLOCKS' ? 2.1 : 1.4}
                  strokeDasharray={isHypothetical ? '4 3' : isInferred ? '6 4' : undefined}
                  markerEnd={isInferred ? 'url(#rm-arrow-inferred)' : 'url(#rm-arrow-verified)'}
                />
                <rect
                  x={midX - 46}
                  y={midY - 8}
                  width={92}
                  height={15}
                  rx={3}
                  fill="#0B1424"
                  fillOpacity={0.9}
                />
                <text
                  x={midX}
                  y={midY + 2}
                  textAnchor="middle"
                  fill={isInferred ? '#F5CD47' : '#B6C2CF'}
                  fontSize="9"
                  fontFamily="Inter, sans-serif"
                >
                  {edge.label.length > 17 ? edge.label.slice(0, 16) + '…' : edge.label}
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
            const palette = ENTITY_STYLE[node.entityType] || ENTITY_STYLE.issue;
            const w = isRoot ? 200 : 168;
            const h = isRoot ? 60 : 52;
            const rx = node.entityType === 'team' || node.entityType === 'user' ? 18 : node.entityType === 'confluence_page' ? 4 : 7;

            return (
              <g
                key={node.id}
                transform={`translate(${pt.x - w / 2}, ${pt.y - h / 2})`}
                opacity={isHighlighted ? 1 : 0.24}
                style={{ cursor: 'pointer', transition: 'opacity 140ms ease' }}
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
                {isSelected && (
                  <rect
                    x={-4}
                    y={-4}
                    width={w + 8}
                    height={h + 8}
                    rx={rx + 3}
                    fill="none"
                    stroke="#579DFF"
                    strokeWidth={1.8}
                    strokeOpacity={0.85}
                  />
                )}
                <rect
                  width={w}
                  height={h}
                  rx={rx}
                  fill={node.simulationStatus === 'hypothetical' ? '#24183A' : palette.fill}
                  stroke={
                    isSelected
                      ? '#FFFFFF'
                      : node.simulationStatus === 'hypothetical'
                        ? '#C084FC'
                        : node.simulationStatus === 'elevated' || node.simulationStatus === 'newly_exposed'
                          ? '#F5CD47'
                          : isRoot
                            ? '#579DFF'
                            : palette.stroke
                  }
                  strokeWidth={isSelected ? 2.2 : isRoot ? 2 : 1.3}
                  strokeDasharray={!node.verified ? '5 3' : undefined}
                />
                <rect
                  x={1}
                  y={6}
                  width={3.5}
                  height={h - 12}
                  rx={2}
                  fill={riskAccent(node.riskLevel)}
                />
                <text
                  x={11}
                  y={16}
                  fill={node.simulationStatus === 'hypothetical' ? '#E9D5FF' : '#9FADBC'}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="monospace"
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
                  x={w - 9}
                  y={16}
                  textAnchor="end"
                  fill={riskAccent(node.riskLevel)}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="sans-serif"
                >
                  {node.riskLevel.toUpperCase()}
                </text>
                <text
                  x={11}
                  y={32}
                  fill="#FFFFFF"
                  fontSize="11.5"
                  fontWeight="700"
                  fontFamily="Inter, sans-serif"
                >
                  {node.key.length > 22 ? node.key.slice(0, 21) + '…' : node.key}
                </text>
                <text
                  x={11}
                  y={h - 7}
                  fill="#B6C2CF"
                  fontSize="9.5"
                  fontFamily="Inter, sans-serif"
                >
                  {(node.ownerName || node.relationshipToRoot || '').slice(0, 24)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="rm-graph-legend">
        <span>━━ Solid: Verified source link</span>
        <span style={{ color: '#F5CD47' }}>┅┅ Dashed: Inferred (unverified)</span>
        <span style={{ color: '#E9D5FF' }}>┅┅ Violet: Hypothetical assumption</span>
        <span style={{ color: '#FF9C93' }}>● Red accent: Blocking / Critical</span>
        <span>Drag nodes · Click to inspect</span>
      </div>

      {hoveredNode && (
        <div className="rm-graph-tooltip">
          <div style={{ fontWeight: 700, marginBottom: 3 }}>
            {hoveredNode.key} ({hoveredNode.entityType.replace('_', ' ')})
          </div>
          <div style={{ color: '#DCE4EE', marginBottom: 4 }}>{hoveredNode.impactExplanation}</div>
          <div style={{ fontSize: 11, color: '#9FADBC' }}>
            Source: {hoveredNode.sourceSystem} · {hoveredNode.verified ? 'Verified' : 'Inferred'} · Owner:{' '}
            {hoveredNode.ownerName || 'Unknown'}
          </div>
        </div>
      )}
    </div>
  );
};
