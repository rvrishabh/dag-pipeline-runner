import {
  Controls,
  type Edge,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react';
import { useEffect, useMemo, useRef } from 'react';
import type { TaskStatus } from '../api/types';
import { type GraphItem, layoutGraph } from '../lib/graph-layout';
import { STATUS, StatusIcon } from './status';

export interface GraphTask extends GraphItem {
  name: string;
  status?: TaskStatus;
}

interface Props {
  tasks: GraphTask[];
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
}

const WIDTH = 176;
const HEIGHT = 48;
const COLUMN_GAP = 56;
const ROW_GAP = 20;
const FIT = { padding: '24px', maxZoom: 1 } as const;

type TaskNode = Node<{ task: GraphTask; isSelected: boolean }, 'task'>;

function TaskNodeView({ data: { task, isSelected } }: NodeProps<TaskNode>) {
  return (
    <div
      style={{ width: WIDTH, height: HEIGHT }}
      title={task.name}
      className={`flex items-center gap-2 rounded border-2 bg-white px-3 text-sm font-semibold ${
        task.status ? STATUS[task.status].node : 'border-line'
      } ${isSelected ? 'ring-2 ring-ink ring-offset-2' : ''}`}
    >
      <Handle type="target" position={Position.Left} />
      {task.status && <StatusIcon status={task.status} />}
      <span className="truncate">{task.name || 'Unnamed task'}</span>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { task: TaskNodeView };

function Graph({ tasks, selectedKey, onSelect }: Props) {
  const { fitView } = useReactFlow();
  const frame = useRef<HTMLDivElement>(null);
  const { nodes, edges, rows } = useMemo(() => {
    const positions = layoutGraph(tasks);
    return {
      rows: Math.max(1, ...[...positions.values()].map(({ row }) => row + 1)),
      nodes: tasks.map((task): TaskNode => {
        const { column, row } = positions.get(task.key)!;
        return {
          id: task.key,
          type: 'task',
          position: { x: column * (WIDTH + COLUMN_GAP), y: row * (HEIGHT + ROW_GAP) },
          width: WIDTH,
          height: HEIGHT,
          data: { task, isSelected: task.key === selectedKey },
        };
      }),
      edges: tasks.flatMap(({ key, dependsOn }) =>
        dependsOn.map((parent): Edge => ({
          id: `${parent}>${key}`,
          source: parent,
          target: key,
          markerEnd: { type: MarkerType.ArrowClosed, color: '#8fa39c' },
        })),
      ),
    };
  }, [tasks, selectedKey]);

  // Fit again when tasks move or the frame changes size.
  const shape = nodes.map(({ id, position }) => `${id}:${position.x},${position.y}`).join();
  useEffect(() => {
    const observer = new ResizeObserver(() => requestAnimationFrame(() => void fitView(FIT)));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, [shape, fitView]);

  return (
    // The same information is in the task list, which works with a keyboard.
    <div
      ref={frame}
      aria-hidden
      className="rounded border border-line bg-white"
      style={{ height: Math.min(420, Math.max(140, rows * (HEIGHT + ROW_GAP) + 48)) }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        minZoom={0.1}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={Boolean(onSelect)}
        zoomOnScroll={false}
        preventScrolling={false}
        onNodeClick={(_, node) => onSelect?.(node.id)}
      >
        {tasks.length > 12 && <Controls showInteractive={false} />}
      </ReactFlow>
    </div>
  );
}

export function PipelineGraph(props: Props) {
  return (
    <ReactFlowProvider>
      <Graph {...props} />
    </ReactFlowProvider>
  );
}
