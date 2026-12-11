import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch, toast } from '@teamhub/ui';
import { friendlyError, useMe, useSupabase, type IntegrationClient } from '@teamhub/sdk';

/** In a chat channel's settings: "Post new announcements here". */
function FeedSwitch({ channel }: { channel: { id: string; team_id: string | null } }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const feed = useQuery({
    queryKey: ['chat', 'ann-feed', channel.id],
    queryFn: async () =>
      !!(await sb.from('ix_annchat_feeds').select('channel_id').eq('channel_id', channel.id).maybeSingle())
        .data,
  });
  return (
    <Switch
      checked={!!feed.data}
      disabled={feed.isLoading}
      label="Post new announcements here"
      description={
        channel.team_id
          ? 'New announcements for this team (and for everyone) show up here, so people can talk about them.'
          : 'New announcements for everyone show up here. Team-only announcements go to that team’s channels instead.'
      }
      onChange={async (on) => {
        const { error } = on
          ? await sb.from('ix_annchat_feeds').insert({ channel_id: channel.id, created_by: me.id })
          : await sb.from('ix_annchat_feeds').delete().eq('channel_id', channel.id);
        if (error) return toast.error(friendlyError(error));
        qc.invalidateQueries({ queryKey: ['chat', 'ann-feed', channel.id] });
      }}
    />
  );
}

const client: IntegrationClient = {
  id: 'announcements+chat',
  slots: { 'chat.channel-settings': FeedSwitch },
};
export default client;
