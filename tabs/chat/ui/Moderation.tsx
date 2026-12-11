import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Filter, Flag, History, MicOff, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Segmented,
  Select,
  Sheet,
  Spinner,
  Textarea,
  formatDateTime,
  safeHref,
  toast,
  useConfirm,
} from '@teamhub/ui';
import {
  friendlyError,
  PersonName,
  TeamBadge,
  TeamScopePicker,
  useCan,
  useMe,
  useRows,
  useSignedUrls,
  useSupabase,
  useTeamScope,
} from '@teamhub/sdk';
import type { Filter as FilterRow, HistoryRow, Message, Mute, Report } from './data';

type View = 'reports' | 'mutes' | 'filters' | 'record';

/** Reports, active mutes and (for mentors) the record of deleted and edited messages. */
export function ModerationPanel({
  onClose,
  onOpenMessage,
}: {
  onClose: () => void;
  onOpenMessage: (channelId: string, messageId: string) => void;
}) {
  const canModerate = useCan('chat.moderate');
  const canReview = useCan('chat.review');
  const [view, setView] = useState<View>(canModerate ? 'reports' : 'record');
  const options: { value: View; label: string; icon: ReactNode }[] = [];
  if (canModerate)
    options.push(
      { value: 'reports', label: 'Reports', icon: <Flag className="size-4" /> },
      { value: 'mutes', label: 'Muted', icon: <MicOff className="size-4" /> },
      { value: 'filters', label: 'Filters', icon: <Filter className="size-4" /> },
    );
  if (canReview)
    options.push({ value: 'record', label: 'Deleted & edited', icon: <History className="size-4" /> });
  return (
    <Sheet open onOpenChange={(v) => !v && onClose()} title="Chat moderation" width="w-[min(100vw,560px)]">
      <div className="space-y-4">
        {options.length > 1 && <Segmented value={view} onChange={setView} options={options} />}
        {view === 'reports' && canModerate && <Reports onOpenMessage={onOpenMessage} />}
        {view === 'mutes' && canModerate && <Mutes />}
        {view === 'filters' && canModerate && <Filters />}
        {view === 'record' && canReview && <Record onOpenMessage={onOpenMessage} />}
      </div>
    </Sheet>
  );
}

function Reports({ onOpenMessage }: { onOpenMessage: (channelId: string, messageId: string) => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [showClosed, setShowClosed] = useState(false);
  const reports = useRows<Report>(['chat', 'reports', showClosed], (s) => {
    let q = s
      .from('chat_reports')
      .select('*, chat_messages(id, channel_id, author, body, deleted_at, created_at)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (!showClosed) q = q.is('resolved_at', null);
    return q;
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['chat'] });
  const run = async (fn: string, args: object, done: string) => {
    const { error } = await sb.rpc(fn, args);
    if (error) return toast.error(friendlyError(error));
    toast.success(done);
    refresh();
  };
  if (reports.isLoading) return <Spinner />;
  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-muted">
        People report messages they think break the team's rules. Moderators get a notification for each new
        report.
      </p>
      {!reports.data?.length ? (
        <EmptyState icon={<Flag />} title={showClosed ? 'No reports' : 'No open reports'} />
      ) : (
        <ul className="space-y-3">
          {reports.data.map((r) => {
            const m = r.chat_messages;
            return (
              <li key={r.id} className="space-y-2 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                  <span>
                    {r.reported_by ? (
                      <>
                        Reported by <PersonName id={r.reported_by} />
                      </>
                    ) : (
                      'Flagged by a word filter'
                    )}{' '}
                    · {formatDateTime(r.created_at)}
                  </span>
                  {r.resolved_at && <Badge tone="success">Closed</Badge>}
                </div>
                {r.reason && <p className="text-[13px]">“{r.reason}”</p>}
                <div className="rounded bg-bg-subtle p-2 text-[13px]">
                  <p className="mb-0.5 text-[12px] font-medium">
                    <PersonName id={m?.author} />
                  </p>
                  {m?.deleted_at ? (
                    <p className="italic text-faint">Message deleted</p>
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{m?.body}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {m && (
                    <Button
                      size="sm"
                      icon={<ExternalLink className="size-4" />}
                      onClick={() => onOpenMessage(m.channel_id, m.id)}
                    >
                      Show in channel
                    </Button>
                  )}
                  {m && !m.deleted_at && (
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<Trash2 className="size-4" />}
                      onClick={async () => {
                        if (
                          !(await confirm({
                            title: 'Delete this message?',
                            body: 'Mentors can still see what it said.',
                            danger: true,
                            confirmLabel: 'Delete',
                          }))
                        )
                          return;
                        run('chat_delete_message', { p_message: m.id }, 'Message deleted and report closed');
                      }}
                    >
                      Delete message
                    </Button>
                  )}
                  {!r.resolved_at && (
                    <Button
                      size="sm"
                      icon={<Check className="size-4" />}
                      onClick={() => run('chat_resolve_report', { p_report: r.id }, 'Report closed')}
                    >
                      Close, no action needed
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button size="sm" variant="ghost" onClick={() => setShowClosed((v) => !v)}>
        {showClosed ? 'Show open reports only' : 'Show closed reports too'}
      </Button>
    </div>
  );
}

function Mutes() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const mutes = useRows<Mute>(['chat', 'mutes'], (s) =>
    s.from('chat_mutes').select('*').gt('until', new Date().toISOString()).order('until'),
  );
  if (mutes.isLoading) return <Spinner />;
  if (!mutes.data?.length)
    return (
      <EmptyState
        icon={<MicOff />}
        title="Nobody is muted"
        body="To mute someone, open the menu on one of their messages."
      />
    );
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {mutes.data.map((m) => (
        <li key={m.id} className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              <PersonName id={m.user_id} />
            </p>
            <p className="text-[12px] text-muted">
              Until {formatDateTime(m.until)} · by <PersonName id={m.created_by} />
              {m.reason ? ` · ${m.reason}` : ''}
            </p>
          </div>
          <Button
            size="sm"
            onClick={async () => {
              const { error } = await sb.rpc('chat_unmute', { p_user: m.user_id, p_team: m.team_id });
              if (error) return toast.error(friendlyError(error));
              toast.success('Unmuted');
              qc.invalidateQueries({ queryKey: ['chat'] });
            }}
          >
            Unmute
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Filters() {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const scope = useTeamScope();
  const [pattern, setPattern] = useState('');
  const [action, setAction] = useState<FilterRow['action']>('block');
  const [teamId, setTeamId] = useState<string | null>(scope);
  const [busy, setBusy] = useState(false);
  const filters = useRows<FilterRow>(['chat', 'filters'], (s) =>
    s.from('chat_filters').select('*').order('pattern'),
  );
  const refresh = () => qc.invalidateQueries({ queryKey: ['chat', 'filters'] });
  const add = async () => {
    const p = pattern.trim();
    if (p.length < 2) return toast.error('Type a word or phrase (at least 2 letters)');
    setBusy(true);
    const { error } = await sb
      .from('chat_filters')
      .insert({ pattern: p, action, team_id: teamId, created_by: me.id });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    setPattern('');
    refresh();
  };
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-muted">
        Filters match whole words and phrases, ignoring capitals, extra spaces and swaps like 0 for o or $ for
        s. <b>Block</b> stops the message and asks the person to reword it. <b>Flag</b> lets it through and
        opens a report for moderators. Only moderators can see this list.
      </p>
      <form
        className="space-y-3 rounded-md border border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Field label="Word or phrase">
          {(id) => (
            <Input id={id} maxLength={60} value={pattern} onChange={(e) => setPattern(e.target.value)} />
          )}
        </Field>
        <Field label="When it's used">
          {() => (
            <Segmented
              value={action}
              onChange={setAction}
              options={[
                { value: 'block', label: 'Block the message' },
                { value: 'flag', label: 'Flag for moderators' },
              ]}
            />
          )}
        </Field>
        <TeamScopePicker value={teamId} onChange={setTeamId} perm="chat.moderate" label="Applies to" />
        <Button type="submit" variant="primary" icon={<Plus className="size-4" />} loading={busy}>
          Add filter
        </Button>
      </form>
      {filters.isLoading ? (
        <Spinner />
      ) : !filters.data?.length ? (
        <EmptyState icon={<Filter />} title="No filters yet" />
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {filters.data.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate font-medium">{f.pattern}</span>
              <Badge tone={f.action === 'block' ? 'danger' : 'neutral'}>
                {f.action === 'block' ? 'Block' : 'Flag'}
              </Badge>
              <TeamBadge teamId={f.team_id} />
              <IconButton
                label={`Remove filter ${f.pattern}`}
                size="sm"
                onClick={async () => {
                  const { error } = await sb.from('chat_filters').delete().eq('id', f.id);
                  if (error) return toast.error(friendlyError(error));
                  refresh();
                }}
              >
                <Trash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Record({ onOpenMessage }: { onOpenMessage: (channelId: string, messageId: string) => void }) {
  const rows = useRows<HistoryRow>(['chat', 'history'], (s) =>
    s
      .from('chat_history')
      .select('*, chat_messages(channel_id, author, created_at)')
      .order('done_at', { ascending: false })
      .limit(200),
  );
  const pictures = useSignedUrls(
    'chat',
    (rows.data ?? []).flatMap((h) => h.images ?? []),
  );
  if (rows.isLoading) return <Spinner />;
  return (
    <div className="space-y-3">
      <Banner tone="info">
        The original text and pictures of every deleted or edited message are kept here for youth protection.
        Only people allowed to review chat (mentors, unless changed) can see this list, and nobody can change
        it from the website.
      </Banner>
      {!rows.data?.length ? (
        <EmptyState icon={<History />} title="Nothing deleted or edited yet" />
      ) : (
        <ul className="space-y-2">
          {rows.data.map((h) => (
            <li key={h.id} className="space-y-1 rounded-md border border-border p-3 text-[13px]">
              <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                <Badge tone={h.action === 'deleted' ? 'danger' : 'neutral'}>
                  {h.action === 'deleted' ? 'Deleted' : 'Edited'}
                </Badge>
                <span>
                  Written by <PersonName id={h.chat_messages?.author} />, {h.action} by{' '}
                  <PersonName id={h.done_by} /> · {formatDateTime(h.done_at)}
                </span>
              </p>
              {h.body && <p className="whitespace-pre-wrap break-words">{h.body}</p>}
              {(h.images ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {h.images.map((p) =>
                    pictures.data?.get(p) ? (
                      <a
                        key={p}
                        href={safeHref(pictures.data.get(p))}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Open deleted picture"
                      >
                        <img
                          src={pictures.data.get(p)}
                          alt=""
                          className="size-20 rounded-md border border-border object-cover"
                        />
                      </a>
                    ) : (
                      <span key={p} className="text-[12px] text-faint">
                        (picture removed)
                      </span>
                    ),
                  )}
                </div>
              )}
              {h.chat_messages && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<ExternalLink className="size-4" />}
                  onClick={() => onOpenMessage(h.chat_messages!.channel_id, h.message_id)}
                >
                  Show in channel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReportDialog({ message, onClose }: { message: Message; onClose: () => void }) {
  const sb = useSupabase();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const { error } = await sb.rpc('chat_report_message', { p_message: message.id, p_reason: reason.trim() });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Thanks. The moderators have been told.');
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Report this message"
      description="Captains and mentors who moderate chat will see your report and your name. The person you report isn't notified."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={send} loading={busy}>
            Send report
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <blockquote className="whitespace-pre-wrap break-words rounded bg-bg-subtle p-2 text-[13px]">
          {message.body}
        </blockquote>
        <Field label="What's wrong?" optional>
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

const DURATIONS = [
  { minutes: 10, label: '10 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 60 * 24, label: '1 day' },
  { minutes: 60 * 24 * 7, label: '1 week' },
];

export function MuteDialog({
  userId,
  teamId,
  onClose,
}: {
  userId: string;
  teamId: string | null;
  onClose: () => void;
}) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await sb.rpc('chat_mute', {
      p_user: userId,
      p_team: teamId,
      p_minutes: minutes,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Muted');
    qc.invalidateQueries({ queryKey: ['chat'] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={
        <>
          Mute <PersonName id={userId} />
        </>
      }
      description="They can still read chat but can't send messages until the time is up. They'll see the reason. Other moderators can unmute them early."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Mute
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="For how long">
          {(id) => (
            <Select id={id} value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))}>
              {DURATIONS.map((d) => (
                <option key={d.minutes} value={d.minutes}>
                  {d.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Reason" optional hint="Shown to them">
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
