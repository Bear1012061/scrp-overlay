/* SCRP Overlay. Copyright (c) Bear112006. All rights reserved.
   Public so it can be read and checked, not open source. No copying, changing
   or reuse, in whole or in part, without written permission from Bear112006. */
/* 911 voice with the AI dispatcher: the same client civ.scrpmdt.com uses
   (civilian/911_voice.js), copied here because the phone can only load its
   own scripts. Keep the two in step. */
/* Browser media only. Credentials, transcripts and CAD tools stay server-side. */
class Civilian911Voice {
  constructor({request, audio, voice = '', onChange = () => {}, onText = () => {}, onBlocked = () => {},
    getMedia = () => navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}}),
    makePeer = () => new RTCPeerConnection(), now = () => performance.now()}) {
    Object.assign(this, {request, audio, voice, onChange, onText, onBlocked, getMedia, makePeer, now});
    this.state = 'off'; this.generation = 0; this.access = null;
    this.stream = null; this.remote = null; this.peer = null;
    this.deadline = 0; this.timer = null; this.connectTimer = null; this.disconnectTimer = null;
    this.readySent = false;
  }
  get busy() { return this.state === 'starting' || this.state === 'active'; }
  /* Typed words during the call (a mic that cuts out). Added to the
     conversation as the caller's message and nothing more: the server sees
     it on the sideband, saves it, and is still the one that asks for a reply.
     The id marks it as typed so history the server added is never mistaken
     for it. */
  sendText(text) {
    text = String(text || '').trim().slice(0, 500);
    if (!text || this.state !== 'active' || !this.channel || this.channel.readyState !== 'open') return false;
    const id = 'typed_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    try {
      this.channel.send(JSON.stringify({type: 'conversation.item.create', item: {
        id: id.slice(0, 32), type: 'message', role: 'user', content: [{type: 'input_text', text}]}}));
      return true;
    } catch { return false; }
  }
  changed(note = '') {
    this.onChange({status: this.state, remaining_seconds: Math.max(0, Math.ceil((this.deadline - this.now()) / 1000)), note});
  }
  sync(voice) {
    if (!this.busy || !voice) return;
    if (voice.status === 'ended') { void this.stop('Voice ended. Continue by text.'); return; }
    if (voice.remaining_seconds > 0) {
      // Polls may shorten, but can never reset or extend the local allowance.
      this.deadline = Math.min(this.deadline, this.now() + voice.remaining_seconds * 1000);
    }
  }
  async start(access) {
    if (this.state !== 'off') return;
    this.access = {...access};
    this.state = 'starting'; this.deadline = this.now() + 180000;
    const generation = ++this.generation;
    const current = () => this.generation === generation && this.busy;
    this.changed('Connecting AI voice. Text remains available.');
    this.connectTimer = setTimeout(() => void this.stop('Voice could not connect. Continue by text.'), 25000);
    this.timer = setInterval(() => {
      if (this.now() >= this.deadline) void this.stop('The three-minute voice allowance has ended. Continue by text.');
      else this.changed();
    }, 250);
    try {
      const stream = await this.getMedia();
      if (!current()) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      for (const track of stream.getTracks()) track.onended = () => { if (current()) void this.stop('Microphone disconnected. Continue by text.'); };
      const peer = this.makePeer(); this.peer = peer;
      peer.ontrack = event => {
        if (!current()) return;
        this.remote = event.streams[0] || new MediaStream([event.track]);
        this.audio.srcObject = this.remote;
        void this.resume();
      };
      peer.onconnectionstatechange = async () => {
        if (!current()) return;
        if (peer.connectionState === 'connected') {
          clearTimeout(this.disconnectTimer);
          if (this.readySent) return;
          this.readySent = true;
          try {
            const ready = await this.request({action: 'ready', ...this.access});
            if (!current()) return;
            if (!ready?.ready) throw new Error('Voice ended');
            this.sync(ready.voice);
            if (!current()) return;
            clearTimeout(this.connectTimer);
            this.state = 'active'; this.changed('Connected to AI. You can speak now.');
          } catch { if (current()) void this.stop('Voice disconnected. Continue by text.'); }
        } else if (peer.connectionState === 'failed' || peer.connectionState === 'closed') {
          void this.stop('Voice disconnected. Continue by text.');
        } else if (peer.connectionState === 'disconnected') {
          clearTimeout(this.disconnectTimer);
          this.disconnectTimer = setTimeout(() => void this.stop('Voice disconnected. Continue by text.'), 3000);
        }
      };
      for (const track of stream.getTracks()) peer.addTrack(track, stream);
      // Required for Realtime events, but this client never sends model/tool events.
      this.channel = peer.createDataChannel('oai-events');
      const offer = await peer.createOffer();
      if (!current()) return;
      await peer.setLocalDescription(offer);
      if (!current()) return;
      const sentAt = this.now();
      // The voice is fixed when the provider session is created, so it
      // travels with the offer. The server validates it against its own
      // allowlist and falls back rather than failing the call.
      const result = await this.request({action: 'start', ...this.access, sdp: offer.sdp, voice: this.voice});
      if (!current()) {
        // A slow SDP response may arrive after cancellation. Stop that same call,
        // never whichever call happens to be active in the page now.
        void this.request({action: 'stop', ...this.access}).catch(() => {});
        return;
      }
      if (!result?.sdp || !(result.voice?.remaining_seconds > 0)) throw new Error('Voice unavailable');
      // Count signaling latency against the allowance, conservatively.
      this.deadline = Math.min(this.deadline, sentAt + result.voice.remaining_seconds * 1000);
      if (this.now() >= this.deadline) throw new Error('Voice expired');
      await peer.setRemoteDescription({type: 'answer', sdp: result.sdp});
    } catch {
      if (current()) await this.stop('AI voice is unavailable or microphone permission was denied. Continue by text.');
    }
  }
  /**
   * Start, or restart, playback of the dispatcher's side.
   *
   * A browser can refuse to play until somebody has interacted with the
   * page, and the refusal is a rejected promise with no sound and no error
   * anywhere: the call looks connected and is silent. That used to be
   * survivable because the audio element carried a play button the caller
   * could press. It does not any more, so the refusal has to be reported
   * and this has to be callable again from a real click.
   */
  async resume() {
    if (!this.audio || !this.audio.srcObject) return false;
    try {
      await this.audio.play();
      this.onBlocked(false);
      return true;
    } catch {
      this.onBlocked(true);
      return false;
    }
  }
  async stop(note = 'Voice stopped. Continue by text.', notify = true) {
    if (!this.busy) return;
    this.state = 'ended'; ++this.generation;
    clearInterval(this.timer); clearTimeout(this.connectTimer); clearTimeout(this.disconnectTimer);
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.peer) { this.peer.onconnectionstatechange = null; this.peer.ontrack = null; this.peer.close(); this.peer = null; }
    if (this.channel) { try { this.channel.close(); } catch {} this.channel = null; }
    if (this.audio.srcObject === this.remote) { this.audio.pause(); this.audio.srcObject = null; }
    this.onBlocked(false);
    this.remote = null;
    this.changed(note);
    if (notify) this.onText(note);
    // Local microphone/audio stop immediately, even during a network outage.
    // The server has its own deadline and abandoned-client watchdog.
    try { await this.request({action: 'stop', ...this.access}); } catch {}
  }
}
/* How loud a frame has to be, while the dispatcher is speaking, to be
   treated as the caller interrupting rather than the room echoing. Set by
   ear: residual echo after cancellation sits well under a tenth of full
   scale, and ordinary close-mic speech runs several times that. */
const ECHO_GATE_PEAK = 0.12;
// Seconds of silence after the last scheduled audio before the gate lifts.
const ECHO_GATE_TAIL = 0.25;

/**
 * The WebSocket half of AI voice, for providers with no SDP exchange.
 *
 * OpenAI hands the browser a media-only WebRTC leg and keeps everything
 * else server-side. xAI's Grok Voice Agent has no equivalent, so the audio
 * is relayed: this class sends raw microphone PCM to our own relay on the
 * bot host, which forwards it to Grok and sends the reply back the same
 * way.
 *
 * What travels over this socket is deliberately thin. Up: audio, and the
 * single word "hangup". Down: audio, and notices. No credential, no
 * prompt, no tool call and no transcript passes through the browser — the
 * relay talks to CAD for all of that, which is what keeps a caller from
 * writing their own dispatch record.
 *
 * Audio is 16-bit PCM at 24 kHz, mono, both ways. The AudioContext is
 * opened at that rate so nothing has to be resampled here; a browser that
 * refuses the rate is handled by resampling on the way in, since a wrong
 * rate is a chipmunk dispatcher rather than an error anybody would report.
 */
class Civilian911VoiceSocket {
  constructor({request, audio, voice = '', onChange = () => {}, onText = () => {}, onBlocked = () => {},
    /* Echo cancellation is the whole reason this is spelled out. The
       dispatcher's voice comes out of the caller's speakers and straight
       back into their microphone; forwarded on, Grok's turn detection hears
       it as the caller speaking and the dispatcher interrupts itself
       mid-sentence, every sentence. autoGainControl is here too because a
       gain-riding mic amplifies exactly that residue in the gaps. */
    getMedia = () => navigator.mediaDevices.getUserMedia({audio: {
      echoCancellation: true, noiseSuppression: true, autoGainControl: true}}),
    makeSocket = url => new WebSocket(url),
    makeContext = rate => new (window.AudioContext || window.webkitAudioContext)({sampleRate: rate}),
    now = () => performance.now()}) {
    Object.assign(this, {request, audio, voice, onChange, onText, onBlocked, getMedia, makeSocket, makeContext, now});
    this.state = 'off'; this.generation = 0; this.access = null;
    this.stream = null; this.socket = null; this.ctx = null; this.node = null; this.source = null;
    this.sink = null;
    this.deadline = 0; this.timer = null; this.connectTimer = null;
    this.playAt = 0;
  }
  get busy() { return this.state === 'starting' || this.state === 'active'; }
  /* Typed words during the call (a mic that cuts out): the relay saves
     them to the call and gives them to the dispatcher as the caller's turn. */
  sendText(text) {
    text = String(text || '').trim().slice(0, 500);
    if (!text || this.state !== 'active' || !this.socket || this.socket.readyState !== 1) return false;
    try { this.socket.send(JSON.stringify({type: 'text', text})); return true; } catch { return false; }
  }
  changed(note = '') {
    this.onChange({status: this.state, remaining_seconds: Math.max(0, Math.ceil((this.deadline - this.now()) / 1000)), note});
  }
  sync(voice) {
    if (!this.busy || !voice) return;
    if (voice.status === 'ended') { void this.stop('Voice ended. Continue by text.'); return; }
    if (voice.remaining_seconds > 0) {
      this.deadline = Math.min(this.deadline, this.now() + voice.remaining_seconds * 1000);
    }
  }
  async start(access) {
    if (this.state !== 'off') return;
    this.access = {...access};
    this.state = 'starting'; this.deadline = this.now() + 180000;
    const generation = ++this.generation;
    const current = () => this.generation === generation && this.busy;
    this.changed('Connecting AI voice. Text remains available.');
    this.connectTimer = setTimeout(() => void this.stop('Voice could not connect. Continue by text.'), 25000);
    this.timer = setInterval(() => {
      if (this.now() >= this.deadline) void this.stop('The voice allowance has ended. Continue by text.');
      else this.changed();
    }, 250);
    try {
      const stream = await this.getMedia();
      if (!current()) { stream.getTracks().forEach(t => t.stop()); return; }
      this.stream = stream;
      for (const track of stream.getTracks()) {
        track.onended = () => { if (current()) void this.stop('Microphone disconnected. Continue by text.'); };
      }

      const sentAt = this.now();
      const result = await this.request({action: 'relay_start', ...this.access, voice: this.voice});
      if (!current()) {
        void this.request({action: 'stop', ...this.access}).catch(() => {});
        return;
      }
      if (!result?.relay?.url || !result?.relay?.ticket || !(result.voice?.remaining_seconds > 0)) {
        throw new Error('Voice unavailable');
      }
      this.deadline = Math.min(this.deadline, sentAt + result.voice.remaining_seconds * 1000);
      if (this.now() >= this.deadline) throw new Error('Voice expired');

      await this.openAudio(stream);
      if (!current()) return;

      const url = result.relay.url + (result.relay.url.includes('?') ? '&' : '?')
        + 'ticket=' + encodeURIComponent(result.relay.ticket);
      const socket = this.makeSocket(url);
      socket.binaryType = 'arraybuffer';
      this.socket = socket;
      socket.onmessage = event => {
        if (!current()) return;
        if (typeof event.data === 'string') {
          let notice = null;
          try { notice = JSON.parse(event.data); } catch { return; }
          if (notice?.type === 'relay.ready') {
            clearTimeout(this.connectTimer);
            this.state = 'active';
            this.changed('Connected to AI. You can speak now.');
          } else if (notice?.type === 'relay.error') {
            void this.stop(notice.error || 'Voice disconnected. Continue by text.');
          }
          return;
        }
        this.play(event.data);
      };
      socket.onclose = () => { if (current()) void this.stop('Voice disconnected. Continue by text.'); };
      socket.onerror = () => { if (current()) void this.stop('Voice disconnected. Continue by text.'); };
    } catch {
      if (current()) await this.stop('AI voice is unavailable or microphone permission was denied. Continue by text.');
    }
  }
  /** Microphone in, 16-bit PCM out, at whatever rate the context gave us. */
  async openAudio(stream) {
    const ctx = this.makeContext(24000);
    this.ctx = ctx;
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
    /* The dispatcher is played into a MediaStream and out through the
       page's <audio> element rather than straight at ctx.destination.
       Browsers build their echo-cancellation reference from what goes to
       the output device through the normal media path; audio written
       directly to an AudioContext destination is not reliably part of it,
       so cancellation quietly does nothing and every word comes back up
       the microphone. It also reuses the element the page already has, so
       the blocked-autoplay handling keeps working. */
    if (ctx.createMediaStreamDestination) {
      this.sink = ctx.createMediaStreamDestination();
      if (this.audio) {
        this.audio.srcObject = this.sink.stream;
        void this.audio.play().then(() => this.onBlocked(false)).catch(() => this.onBlocked(true));
      }
    }
    const source = ctx.createMediaStreamSource(stream);
    this.source = source;
    // ScriptProcessor is deprecated but universally present, and this runs
    // for at most a few minutes on a page doing nothing else.
    const node = ctx.createScriptProcessor(2048, 1, 1);
    this.node = node;
    node.onaudioprocess = event => {
      if (this.state !== 'active' || !this.socket || this.socket.readyState !== 1) return;
      const input = event.inputBuffer.getChannelData(0);
      let peak = 0;
      const pcm = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const clamped = Math.max(-1, Math.min(1, input[i]));
        if (Math.abs(clamped) > peak) peak = Math.abs(clamped);
        pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      }
      /* Second line of defence, for the browsers whose canceller does not
         fully clear it. While the dispatcher is speaking, quiet frames are
         dropped rather than forwarded — that is what echo sounds like once
         cancellation has had a go at it. A frame loud enough to be a person
         still goes through, so the caller can cut in mid-sentence, which is
         a thing people do on real 911 calls. */
      if (this.speaking() && peak < ECHO_GATE_PEAK) return;
      try { this.socket.send(pcm.buffer); } catch {}
    };
    source.connect(node);
    // Required for the processor to run in some browsers; muted so the
    // caller does not hear themselves.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink);
    sink.connect(ctx.destination);
    this.onBlocked(ctx.state !== 'running');
  }
  /** Is the dispatcher talking right now, or about to be? */
  speaking() {
    if (!this.ctx) return false;
    // A little past the last scheduled chunk: the tail of a word is still
    // in the room after the buffer has finished playing.
    return this.playAt > this.ctx.currentTime - ECHO_GATE_TAIL;
  }
  /** Dispatcher audio out, scheduled back to back so it does not stutter. */
  play(buffer) {
    if (!this.ctx || !buffer || buffer.byteLength < 2) return;
    const pcm = new Int16Array(buffer);
    const frame = this.ctx.createBuffer(1, pcm.length, 24000);
    const channel = frame.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 0x8000;
    const node = this.ctx.createBufferSource();
    node.buffer = frame;
    node.connect(this.sink || this.ctx.destination);
    // Never schedule in the past, or chunks pile up and overlap.
    this.playAt = Math.max(this.playAt, this.ctx.currentTime);
    node.start(this.playAt);
    this.playAt += frame.duration;
  }
  async resume() {
    if (!this.ctx) return false;
    try {
      await this.ctx.resume();
      this.onBlocked(this.ctx.state !== 'running');
      return this.ctx.state === 'running';
    } catch {
      this.onBlocked(true);
      return false;
    }
  }
  async stop(note = 'Voice stopped. Continue by text.', notify = true) {
    if (!this.busy) return;
    this.state = 'ended'; ++this.generation;
    clearInterval(this.timer); clearTimeout(this.connectTimer);
    if (this.socket) {
      try { if (this.socket.readyState === 1) this.socket.send(JSON.stringify({type: 'hangup'})); } catch {}
      this.socket.onmessage = this.socket.onclose = this.socket.onerror = null;
      try { this.socket.close(); } catch {}
      this.socket = null;
    }
    if (this.node) { try { this.node.onaudioprocess = null; this.node.disconnect(); } catch {} this.node = null; }
    if (this.source) { try { this.source.disconnect(); } catch {} this.source = null; }
    if (this.sink) { try { this.sink.disconnect(); } catch {} this.sink = null; }
    if (this.audio && this.audio.srcObject) { this.audio.pause(); this.audio.srcObject = null; }
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.ctx) { try { await this.ctx.close(); } catch {} this.ctx = null; }
    this.playAt = 0;
    this.onBlocked(false);
    this.changed(note);
    if (notify) this.onText(note);
    try { await this.request({action: 'stop', ...this.access}); } catch {}
  }
}

/**
 * Pick the client that matches the server's transport.
 *
 * The two are interchangeable from the page's point of view: same
 * constructor options, same start/stop/sync/resume, same events. Which one
 * a caller gets is the admin panel's provider setting, reported on the
 * voice payload — not something the page decides.
 */
function make911Voice(options, transport) {
  return transport === 'websocket'
    ? new Civilian911VoiceSocket(options)
    : new Civilian911Voice(options);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Civilian911Voice;
  module.exports.Civilian911Voice = Civilian911Voice;
  module.exports.Civilian911VoiceSocket = Civilian911VoiceSocket;
  module.exports.make911Voice = make911Voice;
}
