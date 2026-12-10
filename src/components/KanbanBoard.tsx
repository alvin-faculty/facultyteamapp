'use client';

import { useState, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  getFirstCollision,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TaskCard } from '@/components/TaskCard';
import { TaskDetailPanel } from '@/components/TaskDetailPanel';
import { NewTaskDialog } from '@/components/NewTaskDialog';
import { NewSectionButton } from '@/components/NewSectionButton';
import { reorderTasks } from '@/lib/actions/tasks';
import type { RunningTimeEntry } from '@/lib/actions/time-entries';
import { sectionColorClass } from '@/lib/section-color';
import { cn } from '@/lib/utils';
import type {
  Profile,
  Section,
  Task,
  TaskAssignee,
  TaskCommentWithAuthor,
} from '@/lib/supabase/types';
import { sortByPriorityThen } from '@/lib/task-sort';

function orderedForSection(tasks: Task[], sectionId: string): Task[] {
  return sortByPriorityThen(
    tasks.filter(
      (t) => t.parent_task_id === null && t.section_id === sectionId,
    ),
    (a, b) => a.position - b.position,
  );
}

function TaskCardPreview({ task }: { task: Task }) {
  return (
    <div className='w-72 rounded-lg bg-background px-3 py-2.5 shadow-lg'>
      <div className='flex items-start gap-2'>
        <div className='mt-0.5 size-4 shrink-0 rounded border' />
        <div className='min-w-0 flex-1 space-y-0.5'>
          <div className='flex items-center gap-1.5'>
            {task.high_priority && (
              <span className='size-1.5 shrink-0 rounded-full bg-destructive' />
            )}
            <p
              className={cn(
                'text-[13px] font-medium',
                task.completed && 'text-muted-foreground line-through',
              )}
            >
              {task.title}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function SortableTaskRow({
  task,
  projectId,
  assignees,
  commentCount,
  childTasks,
  assigneesByTask,
  commentCountByTask,
  onOpenTask,
}: {
  task: Task;
  projectId: string;
  assignees: Profile[];
  commentCount: number;
  childTasks: Task[];
  assigneesByTask: Record<string, Profile[]>;
  commentCountByTask: Record<string, number>;
  onOpenTask: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id });

  // The whole wrapper (card + subtasks) is the sortable node so subtasks move
  // with their parent; only the card itself is the drag handle.
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('space-y-1.5', isDragging && 'opacity-0')}
    >
      <div
        ref={setActivatorNodeRef}
        className='touch-none'
        {...listeners}
        {...attributes}
      >
        <TaskCard
          task={task}
          projectId={projectId}
          assignees={assignees}
          commentCount={commentCount}
          onClick={() => !isDragging && onOpenTask(task.id)}
        />
      </div>
      {childTasks.length > 0 && (
        <div className='ml-3 space-y-1.5 border-l pl-3'>
          {childTasks.map((sub) => (
            <TaskCard
              key={sub.id}
              task={sub}
              projectId={projectId}
              assignees={assigneesByTask[sub.id] ?? []}
              commentCount={commentCountByTask[sub.id] ?? 0}
              indented
              onClick={() => onOpenTask(sub.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Column({
  section,
  sectionIndex,
  tasks,
  allTasks,
  projectId,
  assigneesByTask,
  commentCountByTask,
  onOpenTask,
}: {
  section: Section;
  sectionIndex: number;
  tasks: Task[];
  allTasks: Task[];
  projectId: string;
  assigneesByTask: Record<string, Profile[]>;
  commentCountByTask: Record<string, number>;
  onOpenTask: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: section.id });
  const completed = tasks.filter((t) => t.completed).length;
  const highPriority = tasks.filter((t) => t.high_priority);
  const normalPriority = tasks.filter((t) => !t.high_priority);

  function renderRow(task: Task) {
    const childTasks = sortByPriorityThen(
      allTasks.filter((t) => t.parent_task_id === task.id),
      (a, b) => a.position - b.position,
    );
    return (
      <SortableTaskRow
        key={task.id}
        task={task}
        projectId={projectId}
        assignees={assigneesByTask[task.id] ?? []}
        commentCount={commentCountByTask[task.id] ?? 0}
        childTasks={childTasks}
        assigneesByTask={assigneesByTask}
        commentCountByTask={commentCountByTask}
        onOpenTask={onOpenTask}
      />
    );
  }

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex h-full w-72 shrink-0 flex-col rounded-lg bg-card p-2',
        isOver && 'bg-muted/50',
      )}
    >
      <div className='flex items-center justify-between px-1 pb-2'>
        <div className='flex items-center gap-2'>
          <span
            className={cn(
              'size-2.5 rounded-full',
              sectionColorClass(sectionIndex),
            )}
          />
          <span className='heading-4'>{section.name}</span>
        </div>
        <span className='text-xs text-muted-foreground'>
          {completed}/{tasks.length}
        </span>
      </div>
      <div className='flex-1 space-y-2 overflow-y-auto pr-1 pb-2'>
        {/* Two separate sortable groups keep high-priority tasks pinned on top:
            items in one group never shift to make room for items in the other. */}
        <SortableContext
          items={highPriority.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {highPriority.map(renderRow)}
        </SortableContext>
        <SortableContext
          items={normalPriority.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {normalPriority.map(renderRow)}
        </SortableContext>
      </div>
      <NewTaskDialog projectId={projectId} sectionId={section.id} />
    </div>
  );
}

export function KanbanBoard({
  projectId,
  sections,
  tasks,
  profiles,
  taskAssignees,
  comments,
  currentUser,
  runningEntry,
}: {
  projectId: string;
  sections: Section[];
  tasks: Task[];
  profiles: Profile[];
  taskAssignees: TaskAssignee[];
  comments: TaskCommentWithAuthor[];
  currentUser: { id: string; name: string };
  runningEntry: RunningTimeEntry | null;
}) {
  const searchParams = useSearchParams();
  const [prevTasks, setPrevTasks] = useState(tasks);
  const [localTasks, setLocalTasks] = useState(tasks);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() =>
    searchParams.get('task'),
  );
  const [, startTransition] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  if (tasks !== prevTasks) {
    setPrevTasks(tasks);
    setLocalTasks(tasks);
  }

  const sectionIds = new Set(sections.map((s) => s.id));

  // Resolve whatever the pointer is over to the nearest task in the same
  // priority group of that column (falling back to the column itself when empty).
  const collisionDetection: CollisionDetection = (args) => {
    const pointerHits = pointerWithin(args);
    const hits = pointerHits.length > 0 ? pointerHits : rectIntersection(args);
    const firstId = getFirstCollision(hits, 'id');
    if (firstId === null) return hits;

    const hitTask = localTasks.find(
      (t) => t.id === firstId && t.parent_task_id === null,
    );
    const columnId =
      hitTask?.section_id ??
      (sectionIds.has(String(firstId)) ? String(firstId) : null);
    if (!columnId) return hits;

    const draggedTask = localTasks.find((t) => t.id === args.active.id);
    const columnTasks = orderedForSection(localTasks, columnId);
    const sameGroup = columnTasks.filter(
      (t) => t.high_priority === draggedTask?.high_priority,
    );
    const candidates = new Set(
      (sameGroup.length > 0 ? sameGroup : columnTasks).map((t) => t.id),
    );
    if (candidates.size === 0) return hits;

    const closest = closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) =>
        candidates.has(String(c.id)),
      ),
    });
    return closest.length > 0 ? closest : hits;
  };

  const commentCountByTask = comments.reduce<Record<string, number>>(
    (acc, c) => {
      acc[c.task_id] = (acc[c.task_id] ?? 0) + 1;
      return acc;
    },
    {},
  );

  const assigneesByTask = taskAssignees.reduce<Record<string, Profile[]>>(
    (acc, ta) => {
      const profile = profiles.find((p) => p.id === ta.user_id);
      if (!profile) return acc;
      (acc[ta.task_id] ??= []).push(profile);
      return acc;
    },
    {},
  );

  const topLevelTasks = localTasks.filter((t) => t.parent_task_id === null);
  const completedTotal = topLevelTasks.filter((t) => t.completed).length;
  const pct =
    topLevelTasks.length > 0
      ? Math.round((completedTotal / topLevelTasks.length) * 100)
      : 0;

  function handleDragStart(event: DragStartEvent) {
    const task = localTasks.find((t) => t.id === event.active.id);
    setActiveTask(task ?? null);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveTask(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const moving = localTasks.find((t) => t.id === active.id);
    if (!moving || moving.section_id === null) return;

    // Dropped on a task, or on an (empty) column itself?
    const overTask = localTasks.find(
      (t) => t.id === over.id && t.parent_task_id === null,
    );
    const targetSectionId =
      overTask?.section_id ??
      (sectionIds.has(String(over.id)) ? String(over.id) : null);
    if (!targetSectionId) return;

    const sourceSectionId = moving.section_id;
    const sameColumn = sourceSectionId === targetSectionId;

    const sourceList = orderedForSection(localTasks, sourceSectionId);
    const targetList = (
      sameColumn ? sourceList : orderedForSection(localTasks, targetSectionId)
    ).filter((t) => t.id !== moving.id);

    // High-priority tasks occupy the top of a column; keep the insertion
    // index inside the moving task's own priority group.
    const highCount = targetList.filter((t) => t.high_priority).length;
    const groupStart = moving.high_priority ? 0 : highCount;
    const groupEnd = moving.high_priority ? highCount : targetList.length;

    let index = targetList.length;
    if (overTask) {
      const overIndex = targetList.findIndex((t) => t.id === overTask.id);
      if (sameColumn) {
        const oldIndex = sourceList.findIndex((t) => t.id === moving.id);
        const originalOverIndex = sourceList.findIndex(
          (t) => t.id === overTask.id,
        );
        index = originalOverIndex > oldIndex ? overIndex + 1 : overIndex;
      } else {
        const translated = active.rect.current.translated;
        const isBelow =
          translated !== null &&
          translated.top + translated.height / 2 >
            over.rect.top + over.rect.height / 2;
        index = overIndex + (isBelow ? 1 : 0);
      }
    }
    index = Math.min(Math.max(index, groupStart), groupEnd);

    const newTarget = [
      ...targetList.slice(0, index),
      moving,
      ...targetList.slice(index),
    ];
    const newSource = sameColumn
      ? []
      : sourceList.filter((t) => t.id !== moving.id);

    // Renumber both affected columns 0..n-1, sending only rows that changed.
    const original = new Map(localTasks.map((t) => [t.id, t]));
    const changes = (list: Task[], sectionId: string) =>
      list.flatMap((t, position) => {
        const before = original.get(t.id);
        return before &&
          before.section_id === sectionId &&
          before.position === position
          ? []
          : [{ id: t.id, section_id: sectionId, position }];
      });

    const updates = [
      ...changes(newTarget, targetSectionId),
      ...changes(newSource, sourceSectionId),
    ];
    if (updates.length === 0) return;

    const updatesById = new Map(updates.map((u) => [u.id, u]));
    setLocalTasks((prev) =>
      prev.map((t) => {
        const u = updatesById.get(t.id);
        return u ? { ...t, section_id: u.section_id, position: u.position } : t;
      }),
    );

    startTransition(async () => {
      try {
        await reorderTasks(projectId, updates);
      } catch (err) {
        setLocalTasks(tasks);
        toast.error(
          err instanceof Error ? err.message : 'Failed to reorder tasks',
        );
      }
    });
  }

  const selectedTask = localTasks.find((t) => t.id === selectedTaskId) ?? null;
  const selectedSectionIndex = selectedTask
    ? sections.findIndex((s) => s.id === selectedTask.section_id)
    : -1;
  const selectedSubtasks = selectedTask
    ? localTasks.filter((t) => t.parent_task_id === selectedTask.id)
    : [];
  const selectedComments = selectedTask
    ? comments.filter((c) => c.task_id === selectedTask.id)
    : [];
  const selectedAssignees = selectedTask
    ? (assigneesByTask[selectedTask.id] ?? [])
    : [];
  const selectedParentTask = selectedTask
    ? (localTasks.find((t) => t.id === selectedTask.parent_task_id) ?? null)
    : null;

  return (
    <div className='col-span-12 space-y-3'>
      <div className='flex items-baseline justify-between'>
        <h2 className='heading-4 uppercase'>Workflow</h2>
        {topLevelTasks.length > 0 && (
          <span className='text-[10px] text-muted-foreground'>
            {completedTotal}/{topLevelTasks.length} tasks · {pct}%
          </span>
        )}
      </div>
      <DndContext
        id={`kanban-${projectId}`}
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className='flex h-[70vh] items-stretch gap-4 pb-2'>
          {sections.map((section, index) => (
            <Column
              key={section.id}
              section={section}
              sectionIndex={index}
              tasks={orderedForSection(localTasks, section.id)}
              allTasks={localTasks}
              projectId={projectId}
              assigneesByTask={assigneesByTask}
              commentCountByTask={commentCountByTask}
              onOpenTask={setSelectedTaskId}
            />
          ))}
          <NewSectionButton projectId={projectId} />
        </div>
        <DragOverlay>
          {activeTask && <TaskCardPreview task={activeTask} />}
        </DragOverlay>
      </DndContext>
      <TaskDetailPanel
        key={selectedTaskId ?? 'none'}
        task={selectedTask}
        section={sections[selectedSectionIndex]}
        sectionIndex={selectedSectionIndex}
        parentTask={selectedParentTask}
        projectId={projectId}
        profiles={profiles}
        assignees={selectedAssignees}
        subtasks={selectedSubtasks}
        comments={selectedComments}
        currentUser={currentUser}
        runningEntry={runningEntry}
        onOpenChange={(open) => !open && setSelectedTaskId(null)}
        onNavigateToTask={setSelectedTaskId}
      />
    </div>
  );
}
