export type VisualFrame = { sampleRate: number; spectrum: Uint8Array<ArrayBuffer>; waveform: Uint8Array<ArrayBuffer> };
type CapturableAudio = HTMLAudioElement & { captureStream?: () => MediaStream };

export class PlaybackVisualization {
  private enabled = false;
  private media: CapturableAudio | null = null;
  private graphSource?: AudioNode;
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private frame: VisualFrame | null = null;

  setMedia(media: HTMLAudioElement | null, graphSource?: AudioNode) {
    if (media === this.media && graphSource === this.graphSource) return;
    this.release();
    this.media = media;
    this.graphSource = graphSource;
    this.attach();
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    if (enabled) this.attach();
    else this.release();
  }

  private attach() {
    if (!this.enabled || !this.media || typeof AudioContext === "undefined") return;
    try {
      if (this.graphSource) {
        const context = this.graphSource.context as AudioContext;
        this.context = context;
        this.graphSource.connect(this.makeAnalyser(context));
        return;
      }
      if (!this.media.captureStream) return;
      // Observe a separate stream from the playing element. Its existing speaker route stays connected.
      this.stream = this.media.captureStream();
      this.stream.addEventListener("addtrack", this.connect);
      this.connect();
    } catch {
      this.release();
    }
  }

  private connect = () => {
    const stream = this.stream;
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track || this.analyser) return;
    try {
      this.track = track;
      const context = this.context = new AudioContext();
      const analyser = this.makeAnalyser(context);
      this.source = context.createMediaStreamSource(stream);
      this.source.connect(analyser);
      if (context.state === "suspended") void context.resume().catch(() => {
        if (this.context === context) this.release();
      });
    } catch {
      this.release();
    }
  };

  private makeAnalyser(context: AudioContext) {
    const analyser = this.analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.72;
    this.frame = { sampleRate: context.sampleRate, spectrum: new Uint8Array(analyser.frequencyBinCount), waveform: new Uint8Array(analyser.fftSize) };
    return analyser;
  }

  read(): VisualFrame | null {
    const { media, context, analyser, track, frame } = this;
    if (!analyser || !frame || !media || media.paused || media.ended || context?.state !== "running") return null;
    if (!this.graphSource && (!track || track.readyState !== "live" || !track.enabled || track.muted)) return null;
    analyser.getByteFrequencyData(frame.spectrum);
    analyser.getByteTimeDomainData(frame.waveform);
    return frame;
  }

  private release() {
    this.stream?.removeEventListener("addtrack", this.connect);
    this.source?.disconnect();
    if (this.graphSource && this.analyser) {
      // The output route may already have been released by a failed audio device.
      try { this.graphSource.disconnect(this.analyser); } catch { /* Already detached. */ }
    }
    this.analyser?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop());
    if (!this.graphSource && this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
    this.stream = null;
    this.track = null;
    this.context = null;
    this.source = null;
    this.analyser = null;
    this.frame = null;
  }
}
