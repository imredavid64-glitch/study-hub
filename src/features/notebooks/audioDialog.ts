/** Audio overview dialog: generate a two-host script, show the transcript, and play it with the device's voices (or, if the user opts in and the server has them, studio voices). */
import { esc } from '../../core/util.js';
import { icons, openDialog, toastError } from '../../ui/kit.js';
import { HOSTS, buildAudioScript, canSpeakAudio, createPlayer, createServerPlayer, serverTtsAvailable, type AudioScript, type Player } from './audio.js';

const STUDIO_KEY = 'studyhub_audio_studio';
const readStudioPref = (): boolean => {
  try {
    return localStorage.getItem(STUDIO_KEY) === '1';
  } catch {
    return false;
  }
};
const saveStudioPref = (on: boolean): void => {
  try {
    localStorage.setItem(STUDIO_KEY, on ? '1' : '0');
  } catch {
    /* preference just isn't remembered */
  }
};

export function openAudioOverview(notebookId: string, title: string): void {
  let player: Player | null = null;
  let script: AudioScript | null = null;
  const abort = new AbortController();

  const d = openDialog('Audio overview', {
    wide: true,
    onClose: () => {
      abort.abort();
      player?.stop();
    },
  });
  d.body.innerHTML = `
    <div class="space-y-4">
      <p class="text-sm text-[var(--color-muted)]" data-status>Writing a short two-host discussion of “${esc(title)}”…</p>
      <div class="hidden space-y-3" data-ready>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn-primary btn-sm" data-play><i data-lucide="play" class="w-4 h-4"></i>Play</button>
          <button type="button" class="btn-secondary btn-sm" data-stop><i data-lucide="square" class="w-4 h-4"></i>Stop</button>
          <label class="text-sm text-[var(--color-muted)] flex items-center gap-2 ml-auto">Speed
            <select data-rate class="px-2 py-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-text)]">
              <option value="0.85">0.85×</option><option value="1" selected>1×</option><option value="1.2">1.2×</option><option value="1.5">1.5×</option>
            </select>
          </label>
        </div>
        <label class="hidden items-start gap-2 text-sm text-[var(--color-text)]" data-studio-wrap>
          <input type="checkbox" data-studio class="mt-0.5" />
          <span>Use studio voices<span class="block text-xs text-[var(--color-muted)]">Sends each line of this script to the speech service this app is set up with. Off by default; your device’s voices keep everything on this device.</span></span>
        </label>
        <ol class="space-y-2 max-h-[45vh] overflow-y-auto pr-1" data-lines></ol>
        <p class="text-xs text-[var(--color-muted)]" data-foot></p>
      </div>
    </div>`;
  const status = d.body.querySelector<HTMLElement>('[data-status]')!;
  const ready = d.body.querySelector<HTMLElement>('[data-ready]')!;
  const list = d.body.querySelector<HTMLOListElement>('[data-lines]')!;
  const playBtn = d.body.querySelector<HTMLButtonElement>('[data-play]')!;
  icons();

  function setPlayLabel(playing: boolean): void {
    playBtn.innerHTML = playing
      ? '<i data-lucide="pause" class="w-4 h-4"></i>Pause'
      : `<i data-lucide="play" class="w-4 h-4"></i>${player && player.index > 0 ? 'Resume' : 'Play'}`;
    icons();
  }

  function highlight(i: number): void {
    list.querySelectorAll('li').forEach((li, n) => {
      li.classList.toggle('bg-[var(--color-accent-soft)]', n === i);
    });
    list.children[i]?.scrollIntoView({ block: 'nearest' });
  }

  const studioBox = d.body.querySelector<HTMLInputElement>('[data-studio]')!;
  const studioWrap = d.body.querySelector<HTMLElement>('[data-studio-wrap]')!;
  const foot = d.body.querySelector<HTMLElement>('[data-foot]')!;
  let studioAvailable = false;
  let deviceVoices = false;

  function makePlayer(s: AudioScript): Player {
    const studio = studioAvailable && studioBox.checked;
    const opts = {
      rate: Number(d.body.querySelector<HTMLSelectElement>('[data-rate]')?.value) || 1,
      onLine: highlight,
      onEnd: () => {
        setPlayLabel(false);
        highlight(-1);
      },
      onError: (msg: string) => {
        setPlayLabel(false);
        if (!studio) return toastError(msg);
        // The speech service failed: say so and carry on with the device's voices.
        studioBox.checked = false;
        refresh();
        if (deviceVoices) {
          toastError(`Studio voices failed (${msg}). Switched to your device's voices.`);
          const at = player?.index ?? 0;
          player = makePlayer(s);
          player.play(at);
          setPlayLabel(true);
        } else {
          toastError(`Studio voices failed (${msg}).`);
        }
      },
    };
    return studio ? createServerPlayer(s.lines, opts) : createPlayer(s.lines, opts);
  }

  /** Status line, footnote and Play button follow whichever voices are usable right now. */
  function refresh(): void {
    const studio = studioAvailable && studioBox.checked;
    const canPlay = studio || deviceVoices;
    playBtn.disabled = !canPlay;
    playBtn.closest('div')?.classList.toggle('opacity-60', !canPlay);
    status.textContent =
      script?.notice ??
      (canPlay
        ? 'Ready.'
        : studioAvailable
          ? 'This browser has no built-in voices. Tick “Use studio voices” to listen, or read the transcript.'
          : 'This browser cannot speak aloud, so the transcript is shown for reading.');
    foot.textContent =
      (script?.mode === 'ai' ? 'Written by the AI from your sources and not fact-checked — read the transcript or ask the notebook if something sounds off. ' : '') +
      (studio ? 'Studio voices: each line is sent to the speech service to be read aloud.' : deviceVoices ? 'Voices come from your device; nothing is uploaded.' : '');
  }

  function setup(s: AudioScript, speakable: boolean): void {
    script = s;
    deviceVoices = speakable;
    list.innerHTML = s.lines
      .map(
        (l, i) => `<li data-i="${i}" class="p-2 rounded-lg cursor-pointer text-sm text-[var(--color-text)]">
          <span class="font-medium ${l.speaker === 'A' ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'}">${HOSTS[l.speaker]}:</span> ${esc(l.text)}</li>`,
      )
      .join('');
    refresh();
    player = makePlayer(s);
    // Offer studio voices only when the server has them; the box stays off unless the user chose it before.
    void serverTtsAvailable().then(ok => {
      if (!ok || !d.body.isConnected) return;
      studioAvailable = true;
      studioWrap.classList.remove('hidden');
      studioWrap.classList.add('flex');
      studioBox.checked = readStudioPref();
      refresh();
      if (studioBox.checked) {
        player?.stop();
        player = makePlayer(s);
      }
    });
  }

  buildAudioScript(notebookId, title, { signal: abort.signal })
    .then(s => {
      if (!d.body.isConnected) return;
      const speakable = canSpeakAudio();
      ready.classList.remove('hidden');
      setup(s, speakable);
    })
    .catch(e => {
      if (abort.signal.aborted) return;
      status.textContent = e instanceof Error ? e.message : 'Could not make an audio overview.';
    });

  d.body.addEventListener('click', e => {
    const t = e.target as HTMLElement;
    if (!player || !script) return;
    if (t.closest('[data-play]')) {
      if (player.playing) {
        player.pause();
        setPlayLabel(false);
      } else {
        player.play();
        setPlayLabel(true);
      }
    } else if (t.closest('[data-stop]')) {
      player.stop();
      setPlayLabel(false);
      highlight(-1);
    } else {
      const li = t.closest<HTMLElement>('li[data-i]');
      if (li && !playBtn.disabled) {
        player.play(Number(li.dataset.i));
        setPlayLabel(true);
      }
    }
  });
  d.body.addEventListener('change', e => {
    if ((e.target as HTMLElement).closest('[data-studio]')) {
      saveStudioPref(studioBox.checked);
      if (!script) return;
      const at = player?.index ?? 0;
      const wasPlaying = !!player?.playing;
      player?.stop();
      player = makePlayer(script);
      refresh();
      if (wasPlaying && !playBtn.disabled) {
        player.play(at);
        setPlayLabel(true);
      } else {
        setPlayLabel(false);
        highlight(-1);
      }
      return;
    }
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('[data-rate]');
    if (sel) player?.setRate(Number(sel.value));
  });
}
