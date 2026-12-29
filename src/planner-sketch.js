const sketchImage = (() => {
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const luminance = (r, g, b) => Math.round(.2126 * r + .7152 * g + .0722 * b);

  function rasterize(image, maxSide) {
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function paperSamples(data, width, height, columns, rows) {
    const levels = new Uint8Array(columns * rows);
    const histogram = new Uint16Array(256);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        histogram.fill(0);
        const left = Math.floor(col * width / columns);
        const top = Math.floor(row * height / rows);
        const right = Math.max(left + 1, Math.floor((col + 1) * width / columns));
        const bottom = Math.max(top + 1, Math.floor((row + 1) * height / rows));
        const step = Math.max(1, Math.floor(Math.min(right - left, bottom - top) / 16));
        let count = 0;
        for (let y = top; y < bottom; y += step) {
          for (let x = left; x < right; x += step) {
            histogram[data[y * width + x]]++;
            count++;
          }
        }
        const threshold = Math.ceil(count * .86);
        let sum = 0;
        for (let value = 0; value <= 255; value++) {
          sum += histogram[value];
          if (sum < threshold) continue;
          levels[row * columns + col] = value;
          break;
        }
      }
    }
    return levels;
  }

  function grayscale(pixels) {
    const data = new Uint8Array(pixels.length / 4);
    for (let i = 0; i < data.length; i++) data[i] = luminance(pixels[4 * i], pixels[4 * i + 1], pixels[4 * i + 2]);
    return data;
  }

  function paperProfile(image) {
    const preview = rasterize(image, 192);
    const { width, height } = preview;
    const { data } = preview.getContext('2d').getImageData(0, 0, width, height);
    const gray = grayscale(data);
    const levels = paperSamples(gray, width, height, 8, 8).sort();
    let tinted = 0;
    let warm = 0;
    let colored = 0;
    for (let i = 0; i < gray.length; i++) {
      const [r, g, b] = [data[4 * i], data[4 * i + 1], data[4 * i + 2]];
      if (gray[i] > 170 && Math.max(r, g, b) - Math.min(r, g, b) > 25) tinted++;
      if (gray[i] > 190 && r - b > 5 && g - b > 4) warm++;
      if (gray[i] > 140 && r - g > 12 && r - g > g - b) colored++;
    }
    const tintedPaper = tinted / gray.length > .24;
    return {
      enhanced: levels[32] < 237 || (levels[52] - levels[12] > 20 && levels[12] < 227) || tintedPaper,
      printed: levels[32] < 252 || tintedPaper || warm / gray.length > .16,
      tinted: tintedPaper,
      colorAnnotations: colored / gray.length > .045,
    };
  }

  function normalize(canvas) {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.getImageData(0, 0, width, height);
    const gray = grayscale(pixels.data);
    const columns = Math.ceil(width / 70);
    const rows = Math.ceil(height / 70);
    const paper = paperSamples(gray, width, height, columns, rows);
    const tileX = new Uint16Array(width);
    const fractionX = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      const gx = clamp((x + .5) * columns / width - .5, 0, columns - 1);
      tileX[x] = Math.floor(gx);
      fractionX[x] = gx - tileX[x];
    }
    for (let y = 0; y < height; y++) {
      const gy = clamp((y + .5) * rows / height - .5, 0, rows - 1);
      const row = Math.floor(gy);
      const upper = row * columns;
      const lower = Math.min(row + 1, rows - 1) * columns;
      const dy = gy - row;
      for (let x = 0; x < width; x++) {
        const column = tileX[x];
        const next = Math.min(column + 1, columns - 1);
        const dx = fractionX[x];
        const a = paper[upper + column] * (1 - dx) + paper[upper + next] * dx;
        const b = paper[lower + column] * (1 - dx) + paper[lower + next] * dx;
        const background = a * (1 - dy) + b * dy;
        const i = y * width + x;
        const ink = Math.max(0, background - gray[i] - 7);
        const level = Math.round(255 * Math.exp(-ink / 44));
        pixels.data.fill(level, 4 * i, 4 * i + 3);
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }

  function estimateTilt(image) {
    const preview = rasterize(image, 320);
    const { width, height } = preview;
    const pixels = preview.getContext('2d').getImageData(0, 0, width, height).data;
    const points = [];
    for (let y = 5; y < height - 5; y++) {
      for (let x = 5; x < width - 5; x++) {
        if (pixels[(y * width + x) * 4] < 95) points.push([x - width / 2, y - height / 2]);
      }
    }
    if (points.length < 85) return 0;
    const offset = Math.ceil(Math.hypot(width, height));
    const horizontal = new Uint16Array(2 * offset + 1);
    const vertical = new Uint16Array(horizontal.length);
    function score(degrees) {
      const theta = degrees * Math.PI / 180;
      const sin = Math.sin(theta);
      const cos = Math.cos(theta);
      horizontal.fill(0);
      vertical.fill(0);
      for (const [x, y] of points) {
        horizontal[offset + Math.round(y * cos - x * sin)]++;
        vertical[offset + Math.round(x * cos + y * sin)]++;
      }
      let energy = 0;
      for (let i = 0; i < horizontal.length; i++) energy += horizontal[i] ** 2 + vertical[i] ** 2;
      return energy;
    }

    const initial = score(0);
    let best = { angle: 0, score: initial };
    for (let angle = -12; angle <= 12; angle++) {
      const value = score(angle);
      if (value > best.score) best = { angle, score: value };
    }
    if (best.score < initial * 1.12) return 0;
    const coarse = best.angle;
    for (const angle of [coarse - .5, coarse + .5]) {
      const value = score(angle);
      if (value > best.score) best = { angle, score: value };
    }
    return best.angle * Math.PI / 180;
  }

  function prepare(image) {
    const normalized = rasterize(image, 1800);
    normalize(normalized);
    const { width, height } = normalized;
    const theta = estimateTilt(normalized);
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    function rotated(source) {
      if (!theta) return source;
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(width * cos + height * Math.abs(sin));
      canvas.height = Math.ceil(height * cos + width * Math.abs(sin));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(-theta);
      ctx.drawImage(source, -width / 2, -height / 2, width, height);
      return canvas;
    }
    const canvas = rotated(normalized);

    function sourcePoint(x, y) {
      const dx = x - canvas.width / 2;
      const dy = y - canvas.height / 2;
      return [
        (dx * cos - dy * sin + width / 2) * image.width / width,
        (dx * sin + dy * cos + height / 2) * image.height / height,
      ];
    }
    return { canvas, sourcePoint, digital: rotated(image), deskewed: theta !== 0 };
  }

  async function findSwingDoors(image, isActive) {
    const preview = rasterize(image, 640);
    const { width, height } = preview;
    const data = preview.getContext('2d').getImageData(0, 0, width, height).data;
    const ink = new Uint8Array(width * height);
    const near = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4] > 130) continue;
        ink[y * width + x] = 1;
        for (let row = Math.max(y - 2, 0); row <= Math.min(y + 2, height - 1); row++) {
          near.fill(1, row * width + Math.max(0, x - 2), row * width + Math.min(width, x + 3));
        }
      }
    }
    const hits = [];
    const paired = [];
    const radiusLimit = Math.min(106, Math.min(width, height) * .21);
    let batch = 0;
    for (let radius = 13; radius <= radiusLimit; radius += Math.max(2, Math.round(radius * .085))) {
      if (batch++ % 4 === 0) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (!isActive()) return [];
      }
      for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        for (const sign of [-1, 1]) {
          const vx = -uy * sign;
          const vy = ux * sign;
          const offset = (u, v) => [Math.round(radius * (u * ux + v * vx)), Math.round(radius * (u * uy + v * vy))];
          const wallBefore = [-.12, -.25, -.38, -.52, -.66].map(u => offset(u, 0));
          const wallAfter = [1.12, 1.25, 1.38, 1.52, 1.66].map(u => offset(u, 0));
          const gap = [.3, .48, .65, .82].map(u => offset(u, 0));
          const arc = [];
          const arcInterior = [];
          const arcExterior = [];
          const separation = Math.max(4, radius * .12) / radius;
          for (let angle = 10; angle <= 80; angle += 10) {
            const theta = angle * Math.PI / 180;
            const u = Math.cos(theta);
            const v = Math.sin(theta);
            arc.push(offset(u, v));
            arcInterior.push(offset(u * (1 - separation), v * (1 - separation)));
            arcExterior.push(offset(u * (1 + separation), v * (1 + separation)));
          }
          const leaves = [35, 45, 60, 75, 90].map(angle => {
            const theta = angle * Math.PI / 180;
            return [.28, .46, .65, .83].map(step => offset(step * Math.cos(theta), step * Math.sin(theta)));
          });
          const reverse = offsets => offsets.map(([dx, dy]) => {
            const along = dx * ux + dy * uy;
            return [dx - 2 * along * ux, dy - 2 * along * uy];
          });
          const otherWall = reverse(wallBefore);
          const otherArc = reverse(arc);
          const otherInterior = reverse(arcInterior);
          const otherExterior = reverse(arcExterior);
          const otherLeaves = leaves.map(reverse);
          const middle = [1.03, 1.19, 1.35, 1.51, 1.67, 1.83].map(u => offset(u, 0));
          const solidWall = wallBefore.flatMap(([dx, dy]) =>
            [-2, -1, 0, 1, 2].map(width => [dx + width * vx, dy + width * vy]));
          const otherSolidWall = reverse(solidWall);

          function count(x, y, offsets, mask = near) {
            let total = 0;
            for (const [dx, dy] of offsets) {
              const px = x + dx;
              const py = y + dy;
              if (px >= 0 && py >= 0 && px < width && py < height) total += mask[py * width + px];
            }
            return total;
          }

          function swing(x, y, curvePoints, inside, outside, leafSamples, minimum) {
            const cover = count(x, y, curvePoints);
            if (cover < minimum) return 0;
            const nearby = count(x, y, inside, ink) + count(x, y, outside, ink);
            const exact = count(x, y, curvePoints, ink);
            if (nearby > 3 || exact < 3) return 0;
            const leaf = Math.max(...leafSamples.map(samples => count(x, y, samples)));
            return leaf >= 3 ? 2 * cover + exact + leaf - nearby : 0;
          }

          for (let y = 4; y < height - 4; y += 2) {
            for (let x = 4; x < width - 4; x += 2) {
              if (!near[y * width + x]) continue;
              const before = count(x, y, wallBefore);
              if (before < 4) continue;
              const after = count(x, y, wallAfter);
              const closed = count(x, y, gap, ink);
              if (closed > 2) continue;
              if (after >= 4) {
                const evidence = swing(x, y, arc, arcInterior, arcExterior, leaves, 7);
                const score = evidence + before + after - closed;
                if (score >= 34) hits.push({ x: x + ux * radius / 2, y: y + uy * radius / 2, radius, horizontal: ux !== 0, score,
                  curve: arc.map(([dx, dy]) => [x + dx, y + dy]) });
              }
              // Two arcs opening into the same room can share a wider doorway.
              // Require ink from both leaves and a clear gap between the jambs.
              if (ux + uy < 0 || radius < 15 || radius > 38 || count(x, y, middle, ink) > 2 ||
                  count(x, y, solidWall, ink) < 16) continue;
              const first = swing(x, y, arc, arcInterior, arcExterior, leaves, 5);
              if (first < 15) continue;
              for (let span = Math.round(radius * 2.05); span <= radius * 3.3; span += 2) {
                const endX = x + ux * span;
                const endY = y + uy * span;
                if (endX < 0 || endY < 0 || endX >= width || endY >= height) break;
                if (!near[endY * width + endX] || count(endX, endY, otherWall) < 4 ||
                    count(endX, endY, otherSolidWall, ink) < 16) continue;
                const second = swing(endX, endY, otherArc, otherInterior, otherExterior, otherLeaves, 5);
                if (second < 15) continue;
                const score = first + second;
                paired.push({ x: (x + endX) / 2, y: (y + endY) / 2, radius: span, horizontal: ux !== 0, score, paired: true });
              }
            }
          }
        }
      }
    }

    function sharedTrace(a, b) {
      const matching = (first, second) => first.filter(([x, y]) =>
        second.some(([px, py]) => Math.hypot(px - x, py - y) <= 3)).length;
      return a.curve && b.curve && a.horizontal !== b.horizontal &&
        matching(a.curve, b.curve) >= 4 && matching(b.curve, a.curve) >= 4;
    }

    const retained = [];
    for (const candidates of [hits, paired]) {
      const unique = [];
      candidates.sort((a, b) => b.score - a.score || a.radius - b.radius);
      for (const hit of candidates) {
        if (unique.some(prior => Math.hypot(prior.x - hit.x, prior.y - hit.y) < Math.max(5, Math.min(prior.radius, hit.radius) * .42))) continue;
        if (unique.some(prior => sharedTrace(hit, prior))) continue;
        unique.push(hit);
      }
      retained.push(...unique);
    }
    const scaleX = image.width / width;
    const scaleY = image.height / height;
    return retained.map(hit => {
      const { x, y, radius, horizontal } = hit;
      const halfWidth = horizontal ? radius / 2 : Math.max(2, radius * .1);
      const halfHeight = horizontal ? Math.max(2, radius * .1) : radius / 2;
      return {
        kind: 'door', x: x * scaleX, y: y * scaleY, score: hit.score, paired: hit.paired || false,
        bounds: [Math.max(0, x - halfWidth) * scaleX, Math.max(0, y - halfHeight) * scaleY,
          Math.min(width, x + halfWidth) * scaleX, Math.min(height, y + halfHeight) * scaleY],
      };
    });
  }

  function toOriginal(suggestion, sourcePoint, image) {
    const [left, top, right, bottom] = suggestion.bounds;
    const [x, y] = sourcePoint(suggestion.x, suggestion.y);
    if (x < 0 || y < 0 || x > image.width || y > image.height) return null;
    const corners = [[left, top], [left, bottom], [right, top], [right, bottom]].map(([u, v]) => sourcePoint(u, v));
    const xs = corners.map(point => point[0]);
    const ys = corners.map(point => point[1]);
    const bounds = [
      clamp(Math.min(...xs), 0, image.width), clamp(Math.min(...ys), 0, image.height),
      clamp(Math.max(...xs), 0, image.width), clamp(Math.max(...ys), 0, image.height),
    ];
    return { ...suggestion, x, y, bounds };
  }

  return { paperProfile, prepare, findSwingDoors, toOriginal };
})();
