// Wider groups at high frequencies keep the low end legible without losing the top octave.
export function frequencyBands(spectrum: Uint8Array, count = 84) {
  const bands = new Float32Array(count);
  if (!spectrum.length) return bands;
  const edge = (fraction: number) => Math.floor((spectrum.length + 1) ** fraction - 1);
  for (let i = 0; i < count; i++) {
    const start = Math.min(spectrum.length - 1, edge(i / count));
    const end = Math.min(spectrum.length, Math.max(start + 1, edge((i + 1) / count)));
    let energy = 0;
    for (let bin = start; bin < end; bin++) energy += (spectrum[bin] / 255) ** 2;
    bands[i] = Math.sqrt(energy / (end - start));
  }
  return bands;
}

export function drawSpectrum(ctx: CanvasRenderingContext2D, width: number, height: number,
  history: Float32Array[], current: Float32Array, waveform: Uint8Array) {
  ctx.clearRect(0, 0, width, height);
  const left = width * .035, right = width * .965;
  const ink = ctx.createLinearGradient(left, 0, right, 0);
  ink.addColorStop(0, "#ffc991");
  ink.addColorStop(.23, "#eaf49e");
  ink.addColorStop(.5, "#76f9d4");
  ink.addColorStop(1, "#8bc8ff");
  const rows = [...history, current];
  ctx.lineJoin = "round";
  for (let row = 0; row < rows.length; row++) {
    const age = (rows.length - 1 - row) / 14;
    const base = height * (.78 - age * .34);
    const amplitude = height * (.53 - age * .15);
    const inset = width * age * .09;
    const x0 = left + inset, x1 = right - inset;
    const values = rows[row];
    const ridge = new Path2D();
    for (let i = 0; i < values.length; i++) {
      const x = x0 + (x1 - x0) * i / (values.length - 1);
      const y = base - values[i] * amplitude;
      if (i === 0) ridge.moveTo(x, y); else ridge.lineTo(x, y);
    }
    const surface = new Path2D(ridge);
    surface.lineTo(x1, base);
    surface.lineTo(x0, base);
    surface.closePath();
    const front = row === rows.length - 1;
    const wash = ctx.createLinearGradient(0, base - amplitude, 0, base);
    wash.addColorStop(0, front ? "rgba(69,178,159,.52)" : "rgba(63,122,139,.49)");
    wash.addColorStop(1, front ? "rgba(15,44,48,.88)" : "rgba(9,34,42,.76)");
    ctx.fillStyle = wash;
    ctx.fill(surface);
    ctx.strokeStyle = front ? ink : `rgba(125,221,217,${.62 - age * .4})`;
    ctx.lineWidth = front ? 2.5 : 1;
    ctx.stroke(ridge);
  }
  const baseline = height * .944;
  ctx.beginPath();
  const n = Math.min(waveform.length, Math.ceil(width));
  for (let i = 0; i < n; i++) {
    const sample = waveform[Math.floor(i * waveform.length / n)];
    const x = left + 44 + (right - left - 44) * i / Math.max(1, n - 1);
    const y = baseline - (sample - 128) / 128 * height * .055;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.lineWidth = 1.15;
  ctx.strokeStyle = "#82d8d1";
  ctx.stroke();
}
