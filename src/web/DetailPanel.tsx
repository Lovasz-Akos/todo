import { useEffect, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react';
import type { List, Step, Task, TaskDetail } from '../shared/types.ts';
import { api } from './api.ts';
import { playSound } from './effects.ts';
import { CalendarIcon, CheckIcon, CloseIcon, ListIcon, PlusIcon, StarIcon, SunIcon, TrashIcon } from './icons.tsx';
import { formatCreated, formatDue, todayIso } from './dates.ts';

interface Props {
  taskId: number;
  external: Task | null;
  today: string;
  lists: List[];
  gameLookupAvailable: boolean;
  onChanged: (task: TaskDetail) => void;
  onDeleted: (taskId: number) => void;
  onCelebrate: (task: Task, origin: DOMRect) => void;
  onClose: () => void;
  onError: (err: unknown) => void;
}

type SaveState = 'idle' | 'saving' | 'saved';

function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement> & { minRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { minRows = 1, ...rest } = props;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return <textarea ref={ref} rows={minRows} {...rest} />;
}

export function DetailPanel({
  taskId,
  external,
  today,
  lists,
  gameLookupAvailable,
  onChanged,
  onDeleted,
  onCelebrate,
  onClose,
  onError,
}: Props) {
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [noteState, setNoteState] = useState<SaveState>('idle');
  const [newStep, setNewStep] = useState('');
  const [headPop, setHeadPop] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const pendingNote = useRef<{ id: number; note: string; timer: number } | null>(null);

  const apply = (t: TaskDetail) => {
    setTask(t);
    onChanged(t);
  };

  const flushNote = () => {
    const pending = pendingNote.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingNote.current = null;
    setNoteState('saving');
    api
      .updateTask(pending.id, { note: pending.note })
      .then((t) => {
        onChanged(t);
        setTask((cur) => (cur && cur.id === t.id ? { ...cur, note: t.note } : cur));
        if (!pendingNote.current) setNoteState('saved');
      })
      .catch(onError);
  };

  useEffect(() => {
    let cancelled = false;
    setTask(null);
    setNoteState('idle');
    api
      .task(taskId)
      .then((t) => {
        if (cancelled) return;
        setTask(t);
        setTitle(t.title);
        setNote(t.note);
      })
      .catch(onError);
    return () => {
      cancelled = true;
      flushNote();
    };
  }, [taskId]);

  useEffect(() => {
    if (!external) return;
    setTask((cur) =>
      cur && cur.id === external.id
        ? { ...cur, completed: external.completed, completedAt: external.completedAt, important: external.important }
        : cur,
    );
    if (external.id === taskId && !pendingNote.current) setNote((cur) => (cur.trim() ? cur : external.note));
  }, [external]);

  useEffect(() => {
    const flush = () => flushNote();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  if (!task) return <aside className="detail-panel loading" aria-busy="true" />;

  const update = (patch: Parameters<typeof api.updateTask>[1]) => api.updateTask(task.id, patch).then(apply).catch(onError);

  const saveTitle = () => {
    const trimmed = title.trim();
    if (!trimmed) setTitle(task.title);
    else if (trimmed !== task.title) update({ title: trimmed });
  };

  const changeNote = (value: string) => {
    setNote(value);
    setNoteState('idle');
    if (pendingNote.current) clearTimeout(pendingNote.current.timer);
    pendingNote.current = { id: task.id, note: value, timer: window.setTimeout(flushNote, 700) };
  };

  const lookUpGame = () => {
    setLookingUp(true);
    api
      .gameLength(task.id)
      .then((t) => {
        apply(t);
        setNote((cur) => (cur.trim() ? cur : t.note));
      })
      .catch(onError)
      .finally(() => setLookingUp(false));
  };

  const setSteps = (steps: Step[]) =>
    apply({ ...task, steps, stepsTotal: steps.length, stepsDone: steps.filter((s) => s.completed).length });

  const addStep = () => {
    const value = newStep.trim();
    if (!value) return;
    setNewStep('');
    api
      .addStep(task.id, value)
      .then((s) => setSteps([...task.steps, s]))
      .catch(onError);
  };

  const updateStep = (step: Step, patch: Partial<Pick<Step, 'title' | 'completed'>>) => {
    setSteps(task.steps.map((s) => (s.id === step.id ? { ...s, ...patch } : s)));
    api.updateStep(step.id, patch).catch(onError);
  };

  const deleteStep = (step: Step) => {
    setSteps(task.steps.filter((s) => s.id !== step.id));
    api.deleteStep(step.id).catch(onError);
  };

  const due = task.dueDate ? formatDue(task.dueDate) : null;
  const canLookUp = gameLookupAvailable && !note.trim() && lists.find((l) => l.id === task.listId)?.gameLookup;

  return (
    <aside className="detail-panel" aria-label="Task details">
      <div className="detail-scroll">
        <section className={`detail-card detail-head${headPop ? ' popping' : ''}`}>
          <button
            type="button"
            className="check-hit"
            role="checkbox"
            aria-checked={task.completed}
            aria-label={task.completed ? 'Mark as not completed' : 'Complete task'}
            onClick={(e) => {
              if (!task.completed) {
                onCelebrate(task, e.currentTarget.querySelector('.check-circle')!.getBoundingClientRect());
                setHeadPop(true);
                setTimeout(() => setHeadPop(false), 500);
              }
              update({ completed: !task.completed });
            }}
          >
            <span className="check-circle">
              <CheckIcon />
            </span>
          </button>
          <AutoTextarea
            className={`detail-title${task.completed ? ' done' : ''}`}
            value={title}
            aria-label="Task title"
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
              if (e.key === 'Escape') {
                setTitle(task.title);
                e.stopPropagation();
              }
            }}
          />
          <button
            type="button"
            className={`star-hit${task.important ? ' on' : ''}`}
            aria-pressed={task.important}
            aria-label={task.important ? 'Remove importance' : 'Mark as important'}
            onClick={() => update({ important: !task.important })}
          >
            <StarIcon filled={task.important} />
          </button>
        </section>

        <section className="detail-card steps">
          {task.steps.map((step) => (
            <StepRow key={step.id} step={step} onUpdate={(p) => updateStep(step, p)} onDelete={() => deleteStep(step)} />
          ))}
          <form
            className="step-add"
            onSubmit={(e) => {
              e.preventDefault();
              addStep();
            }}
          >
            <span className="step-add-icon">
              <PlusIcon size={18} />
            </span>
            <input
              value={newStep}
              onChange={(e) => setNewStep(e.target.value)}
              placeholder={task.steps.length ? 'Next step' : 'Add step'}
              aria-label="Add step"
            />
          </form>
        </section>

        <section className="detail-card myday-card">
          {task.myDay === today ? (
            <div className="field myday-field on">
              <SunIcon />
              <span className="field-label">Added to My Day</span>
              <button
                type="button"
                className="icon-btn subtle"
                aria-label="Remove from My Day"
                title="Remove from My Day"
                onClick={() => update({ myDay: null })}
              >
                <CloseIcon size={16} />
              </button>
            </div>
          ) : (
            <button type="button" className="field myday-field" onClick={() => update({ myDay: today })}>
              <SunIcon />
              <span className="field-label">Add to My Day</span>
            </button>
          )}
        </section>

        <section className="detail-card fields">
          <label className="field">
            <CalendarIcon />
            <span className="field-label">{due ? <span className={due.overdue ? 'overdue' : undefined}>Due {due.label}</span> : 'Add due date'}</span>
            <input
              type="date"
              value={task.dueDate ?? ''}
              onChange={(e) => update({ dueDate: e.target.value || null })}
              aria-label="Due date"
            />
          </label>
          <div className="field-chips">
            <button type="button" className="chip" onClick={() => update({ dueDate: todayIso() })}>
              Today
            </button>
            <button type="button" className="chip" onClick={() => update({ dueDate: todayIso(1) })}>
              Tomorrow
            </button>
            {task.dueDate && (
              <button type="button" className="chip" onClick={() => update({ dueDate: null })}>
                Clear
              </button>
            )}
          </div>
          <label className="field">
            <ListIcon />
            <span className="field-label">List</span>
            <select value={task.listId} onChange={(e) => update({ listId: Number(e.target.value) })} aria-label="List">
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="detail-card note">
          <AutoTextarea
            className="note-input"
            value={note}
            minRows={4}
            placeholder="Add note"
            aria-label="Note"
            onChange={(e) => changeNote(e.target.value)}
            onBlur={flushNote}
          />
          {canLookUp && (
            <button type="button" className="chip note-lookup" disabled={lookingUp} onClick={lookUpGame}>
              {lookingUp ? 'Looking up…' : 'Look up game length'}
            </button>
          )}
          <div className="note-status" aria-live="polite">
            {noteState === 'saving' ? 'Saving…' : noteState === 'saved' ? 'Saved' : ''}
          </div>
        </section>
      </div>

      <footer className="detail-footer">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details">
          <CloseIcon />
        </button>
        <span className="detail-created">Created {formatCreated(task.createdAt)}</span>
        <button
          type="button"
          className="icon-btn danger"
          aria-label="Delete task"
          onClick={() => {
            if (!confirm(`Delete "${task.title}"? This can't be undone.`)) return;
            pendingNote.current && clearTimeout(pendingNote.current.timer);
            pendingNote.current = null;
            api
              .deleteTask(task.id)
              .then(() => onDeleted(task.id))
              .catch(onError);
          }}
        >
          <TrashIcon />
        </button>
      </footer>
    </aside>
  );
}

function StepRow({
  step,
  onUpdate,
  onDelete,
}: {
  step: Step;
  onUpdate: (patch: Partial<Pick<Step, 'title' | 'completed'>>) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(step.title);
  const [pop, setPop] = useState(false);
  useEffect(() => setTitle(step.title), [step.title]);

  const save = () => {
    const trimmed = title.trim();
    if (!trimmed) setTitle(step.title);
    else if (trimmed !== step.title) onUpdate({ title: trimmed });
  };

  return (
    <div className={`step-row${step.completed ? ' done' : ''}${pop ? ' popping' : ''}`}>
      <button
        type="button"
        className="check-hit small"
        role="checkbox"
        aria-checked={step.completed}
        aria-label={step.completed ? `Mark step "${step.title}" as not completed` : `Complete step "${step.title}"`}
        onClick={() => {
          if (!step.completed) {
            playSound(undefined, 0.6);
            setPop(true);
            setTimeout(() => setPop(false), 500);
          }
          onUpdate({ completed: !step.completed });
        }}
      >
        <span className="check-circle">
          <CheckIcon size={12} />
        </span>
      </button>
      <input
        className="step-title"
        value={title}
        aria-label="Step title"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setTitle(step.title);
            e.stopPropagation();
          }
        }}
      />
      <button type="button" className="icon-btn subtle" onClick={onDelete} aria-label={`Delete step "${step.title}"`}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}
