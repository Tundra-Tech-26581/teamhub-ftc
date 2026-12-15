/**
 * What chat keeps running on every page (the "core.shell.overlay" slot): the voice call dock, and (Tundra Tech
 * customization) the status heartbeat, which has to run even when the phone menu is closed.
 */
import { VoiceDock } from './Voice';
import { useHeartbeat } from './presence';

export default function ShellOverlay() {
  useHeartbeat();
  return <VoiceDock />;
}
