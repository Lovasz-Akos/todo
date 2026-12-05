import type { Task } from '../shared/types.ts';
import { CalendarIcon, CheckIcon, NoteIcon, StarIcon } from './icons.tsx';
import { formatDue } from './dates.ts';

interface Props {
  task: Task;
  selected: boolean;
  listName?: string;
  onOpen: () => void;
  onToggle: () => void;
  onStar: () => void;
}

export function TaskRow({ task, selected, listName, onOpen, onToggle, onStar }: Props) {
  const due = task.dueDate ? formatDue(task.dueDate) : null;
  const meta = [
    listName && <span key="list">{listName}</span>,
    task.stepsTotal > 0 && <span key="steps">{task.stepsDone} of {task.stepsTotal}</span>,
    due && (
      <span key="due" className={due.overdue && !task.completed ? 'overdue' : undefined}>
        <CalendarIcon size={13} /> {due.label}
      </span>
    ),
    task.note.trim() && (
      <span key="note" title="Has a note">
        <NoteIcon size={13} /> Note
      </span>
    ),
  ].filter(Boolean);

  return (
    <li className={`task-row${selected ? ' selected' : ''}${task.completed ? ' done' : ''}`} onClick={onOpen}>
      <button
        type="button"
        className="check-hit"
        role="checkbox"
        aria-checked={task.completed}
        aria-label={task.completed ? `Mark "${task.title}" as not completed` : `Complete "${task.title}"`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
      >
        <span className="check-circle">
          <CheckIcon />
        </span>
      </button>
      <div className="task-body">
        <div className="task-title">{task.title}</div>
        {meta.length > 0 && <div className="task-meta">{meta}</div>}
      </div>
      <button
        type="button"
        className={`star-hit${task.important ? ' on' : ''}`}
        aria-pressed={task.important}
        aria-label={task.important ? 'Remove importance' : 'Mark as important'}
        onClick={(e) => {
          e.stopPropagation();
          onStar();
        }}
      >
        <StarIcon filled={task.important} />
      </button>
    </li>
  );
}
