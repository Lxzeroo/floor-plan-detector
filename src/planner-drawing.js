function drawPlan(canvas, project, image, result, options = {}) {
  const ctx = canvas.getContext('2d');
  const { width, height } = project.background;
  const size = options.unit ?? 1;
  const nodes = new Map(project.nodes.map(node => [node.id, node]));
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  if (image) ctx.drawImage(image, 0, 0, width, height);
  if (project.background.type === 'sample') drawSample(ctx);

  if (!options.print) {
    ctx.strokeStyle = '#a97432';
    ctx.lineWidth = size;
    ctx.setLineDash([3 * size, 2 * size]);
    for (const node of project.nodes) {
      if (node.verified || !node.bounds) continue;
      const [left, top, right, bottom] = node.bounds;
      ctx.strokeRect(left - size, top - size, right - left + 2 * size, bottom - top + 2 * size);
    }
  }

  ctx.lineCap = 'round';
  ctx.setLineDash([4 * size, 5 * size]);
  ctx.strokeStyle = '#54695d';
  ctx.lineWidth = 1.15 * size;
  for (const [a, b] of project.links) {
    const from = nodes.get(a);
    const to = nodes.get(b);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (result && result.points.length > 1) {
    ctx.beginPath();
    ctx.moveTo(result.points[0].x, result.points[0].y);
    for (const { x, y } of result.points.slice(1)) ctx.lineTo(x, y);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 8 * size;
    ctx.stroke();
    ctx.strokeStyle = '#17654d';
    ctx.lineWidth = 4 * size;
    ctx.stroke();
    for (let i = 1; i < result.points.length; i++) {
      const a = result.points[i - 1];
      const b = result.points[i];
      if (planner.length(a, b) < 46 * size) continue;
      ctx.save();
      ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
      ctx.fillStyle = '#17654d';
      ctx.beginPath();
      ctx.moveTo(7 * size, 0);
      ctx.lineTo(-3 * size, -6 * size);
      ctx.lineTo(-3 * size, 6 * size);
      ctx.fill();
      ctx.restore();
    }
  }

  if (options.scalePoint) {
    const { x, y } = options.scalePoint;
    ctx.strokeStyle = '#284d68';
    ctx.lineWidth = 2 * size;
    ctx.beginPath();
    ctx.moveTo(x - 7 * size, y);
    ctx.lineTo(x + 7 * size, y);
    ctx.moveTo(x, y - 7 * size);
    ctx.lineTo(x, y + 7 * size);
    ctx.stroke();
  }

  if (options.print) {
    for (const node of project.nodes) {
      if (node.source !== 'model' || node.verified) drawPrintedMarker(ctx, project, node, size);
    }
  }
}

function drawSample(ctx) {
  const floor = '#f6f7f2';
  const labels = '#3d4941';
  const wall = '#3d4d43';
  ctx.fillStyle = '#fafbf8';
  ctx.fillRect(0, 0, 1050, 620);
  ctx.fillStyle = '#dce3d9';
  for (let y = 12; y < 620; y += 15) {
    for (let x = 12; x < 1050; x += 15) ctx.fillRect(x, y, 1, 1);
  }

  ctx.fillStyle = '#fff';
  ctx.fillRect(76, 66, 898, 488);
  ctx.fillStyle = floor;
  ctx.fillRect(77, 67, 896, 166);
  ctx.fillRect(77, 403, 896, 150);
  ctx.fillStyle = '#eef4ec';
  ctx.fillRect(321, 403, 328, 150);

  function line(x1, y1, x2, y2, color = wall, thickness = 3) {
    ctx.beginPath();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  line(76, 66, 974, 66, wall, 4);
  line(76, 554, 974, 554, wall, 4);
  for (const x of [76, 974]) {
    line(x, 66, x, 305, wall, 4);
    line(x, 335, x, 554, wall, 4);
  }
  for (const x of [280, 570, 810]) line(x, 66, x, 234);
  for (const x of [320, 650, 820]) line(x, 402, x, 554);
  for (const [a, b] of [[76, 155], [185, 455], [485, 732], [762, 869], [899, 974]]) line(a, 234, b, 234);
  for (const [a, b] of [[76, 180], [210, 455], [485, 721], [751, 875], [905, 974]]) line(a, 402, b, 402);

  const door = (x, y, down) => {
    const direction = down ? 1 : -1;
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#8f9e93';
    ctx.beginPath();
    ctx.moveTo(x - 15, y);
    ctx.lineTo(x - 15, y + direction * 30);
    ctx.arc(x - 15, y, 30, direction * Math.PI / 2, 0, down);
    ctx.stroke();
  };
  for (const x of [170, 470, 747, 884]) door(x, 234, false);
  for (const x of [195, 470, 736, 890]) door(x, 402, true);

  for (const [a, b] of [[108, 241], [317, 527], [610, 775], [834, 946]]) {
    line(a, 66, b, 66, '#a6b7b1', 5);
    line(a, 66, b, 66, '#f7fbf8', 1);
  }
  for (const [a, b] of [[112, 258], [356, 615], [674, 795], [845, 938]]) {
    line(a, 554, b, 554, '#a6b7b1', 5);
    line(a, 554, b, 554, '#f7fbf8', 1);
  }

  function text(label, x, y, font = '600 16px Segoe UI, sans-serif') {
    ctx.fillStyle = labels;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y);
  }
  for (const [label, x, y] of [
    ['Market', 178, 142], ['Arcade', 425, 142], ['Cinema', 690, 142], ['Retail', 892, 142],
    ['Anchor store', 198, 488], ['Food hall', 485, 531], ['Services', 734, 488], ['Retail', 897, 488],
  ]) text(label, x, y);
  text('MAIN CONCOURSE', 525, 296, '600 12px Cascadia Mono, Consolas, monospace');
  text('MALL · GROUND FLOOR', 185, 42, '600 13px Cascadia Mono, Consolas, monospace');
  line(883, 585, 966.33, 585, '#617168', 1.5);
  line(883, 581, 883, 589, '#617168', 1);
  line(966.33, 581, 966.33, 589, '#617168', 1);
  text('10 m', 925, 605, '11px Cascadia Mono, Consolas, monospace');
  const columns = [130, 323, 570, 803, 935];
  ctx.fillStyle = '#d5ded4';
  for (const x of columns) {
    ctx.fillRect(x - 4, 274, 8, 8);
    ctx.fillRect(x - 4, 363, 8, 8);
  }
}

function drawPrintedMarker(ctx, project, node, unit) {
  const start = node.id === project.startId;
  const { width, height } = project.background;
  const colors = node.blocked ? ['#faeae6', '#983a30'] :
    !node.verified && node.kind !== 'junction' ? ['#fbefda', '#81521d'] :
      node.kind === 'exit' ? ['#e8f2eb', '#17654d'] : node.kind === 'window' ? ['#eeeaf4', '#5e5378'] : ['#e7eef2', '#284d68'];
  const radius = (node.kind === 'junction' && !start ? 3 : 8) * unit;
  ctx.beginPath();
  ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI);
  ctx.fillStyle = start ? '#1e2822' : colors[0];
  ctx.fill();
  ctx.strokeStyle = start ? '#fff' : colors[1];
  ctx.lineWidth = unit;
  ctx.stroke();

  ctx.font = `bold ${10 * unit}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = start ? '#fff' : colors[1];
  const letter = start ? 'S' : node.blocked ? '×' : node.kind === 'exit' ? 'E' : node.kind === 'door' ? 'D' : node.kind === 'window' ? 'W' : '';
  ctx.fillText(letter, node.x, node.y);
  if (!start && node.kind !== 'exit') return;
  const label = start ? 'You are here' : node.label;
  const textWidth = Math.min(ctx.measureText(label).width, width * 0.4);
  const labelX = Math.min(Math.max(node.x - textWidth / 2, 5 * unit), width - textWidth - 5 * unit);
  const labelY = node.y > height - 25 * unit ? node.y - 19 * unit : node.y + 17 * unit;
  ctx.fillStyle = '#fff';
  ctx.fillRect(labelX - 3 * unit, labelY - 6 * unit, textWidth + 6 * unit, 12 * unit);
  ctx.fillStyle = '#1e2822';
  ctx.textAlign = 'left';
  ctx.fillText(label, labelX, labelY, textWidth);
  ctx.textBaseline = 'alphabetic';
}
