const wallOpenings = (() => {
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const span = item => Math.max(item.bounds[2] - item.bounds[0], item.bounds[3] - item.bounds[1]);

  function readWalls(canvas) {
    const scale = Math.min(1, 1000 / Math.max(canvas.width, canvas.height));
    const raster = document.createElement('canvas');
    raster.width = Math.round(canvas.width * scale);
    raster.height = Math.round(canvas.height * scale);
    const ctx = raster.getContext('2d');
    ctx.drawImage(canvas, 0, 0, raster.width, raster.height);
    const pixels = ctx.getImageData(0, 0, raster.width, raster.height).data;
    const ink = new Uint8Array(raster.width * raster.height);
    const strokes = new Uint8Array(ink.length);
    for (let i = 0; i < ink.length; i++) {
      const level = pixels[i * 4];
      ink[i] = level < 40 ? 2 : level < 100 ? 1 : 0;
      strokes[i] = level < 139;
    }
    return { width: raster.width, height: raster.height, scale, ink, strokes };
  }

  function tracks(ink, width, y, left, right, half) {
    let lines = 0;
    let strongest = 0;
    let first = 0;
    let last = 0;
    let previous = false;
    for (let offset = -half - 1; offset <= half + 1; offset++) {
      const row = (y + offset) * width;
      let count = 0;
      for (let x = left; x < right; x++) count += ink[row + x] > 0;
      const coverage = count / (right - left);
      strongest = Math.max(strongest, coverage);
      if (coverage >= .73) {
        if (!previous) {
          if (!lines) first = offset;
          lines++;
        }
        last = offset;
      }
      previous = coverage >= .73;
    }
    return { lines, strongest, separation: last - first };
  }

  function leafCoverage(ink, width, height, y, left, right) {
    const length = right - left;
    let best = 0;
    for (const [jamb, along] of [[left, 1], [right, -1]]) {
      for (const slope of [-1.15, -.8, -.55, -.35, .35, .55, .8, 1.15]) {
        let hits = 0;
        for (let index = 0; index < 7; index++) {
          const step = length * (.16 + index * .07);
          const x = Math.round(jamb + along * step);
          const row = Math.round(y + slope * step);
          if (row < 1 || row >= height - 1) continue;
          if (ink[(row - 1) * width + x] || ink[row * width + x] || ink[(row + 1) * width + x]) hits++;
        }
        best = Math.max(best, hits);
      }
    }
    return best;
  }

  const leafSlopes = Array.from({ length: 22 }, (_, i) => .34 + .051 * i);

  function straightLeaf(strokes, width, height, y, left, right) {
    // Sample the stem from a jamb into the opening. Compare shorter and longer
    // traces and penalize neighboring ink from lettering, walls, and hatching.
    const gap = right - left;
    const steps = Array.from({ length: 17 }, (_, i) => gap * (.09 + i * .63 / 16));
    let best = 0;
    for (const [jamb, direction] of [[left, 1], [right, -1]]) {
      const columns = steps.map(step => Math.round(jamb + direction * step));
      for (const sign of [1, -1]) {
        for (const slope of leafSlopes) {
          const rows = steps.map(step => Math.round(y + sign * slope * step));
          for (let shift = -5; shift <= 5; shift++) {
            let hits = 0;
            let first = 0;
            let last = 0;
            let shortHits = 0;
            let spill = 0;
            let shortSpill = 0;
            for (let i = 0; i < steps.length; i++) {
              const row = rows[i] + shift;
              if (row < 4 || row >= height - 4) continue;
              const at = row * width + columns[i];
              const hit = strokes[at - width] || strokes[at] || strokes[at + width];
              const sideInk = strokes[at - 4 * width] + strokes[at + 4 * width];
              hits += hit;
              spill += sideInk;
              if (i < 5) first += hit;
              if (i >= 12) last += hit;
              if (i < 13) {
                shortHits += hit;
                shortSpill += sideInk;
              }
            }
            const full = .69 * hits / 17 + .14 * first / 5 + .17 * last / 5 - .48 * spill / 34;
            const short = .79 * shortHits / 13 + .16 * first / 5 - .54 * shortSpill / 26 - .04;
            best = Math.max(best, full, short);
          }
        }
      }
    }
    return best;
  }

  function stairTreads(strokes, width, height, row, left, right) {
    const gap = right - left;
    const from = left + Math.round(gap * .20);
    const to = right - Math.round(gap * .20);
    for (const side of [-1, 1]) {
      let previous = -5;
      let previousSpacing = 0;
      let repeated = 0;
      for (let offset = 9; offset < gap * 1.6; offset++) {
        const y = row + side * offset;
        if (y < 0 || y >= height) break;
        let ink = 0;
        for (let x = from; x < to; x++) ink += strokes[y * width + x];
        if (ink < (to - from) * .82) continue;
        const spacing = offset - previous;
        previous = offset;
        if (spacing < 5) continue;
        repeated = previousSpacing && Math.abs(spacing - previousSpacing) <= previousSpacing * .32 ? repeated + 1 : 1;
        if (repeated >= 3) return true;
        previousSpacing = spacing;
      }
    }
    return false;
  }

  function findGaps(ink, strokes, width, height, scale, vertical) {
    const solid = new Uint32Array(width * (height + 1));
    for (let i = 0; i < ink.length; i++) solid[i + width] = solid[i] + (ink[i] === 2);
    const found = [];
    const band = new Uint8Array(width);
    for (const half of [2, 3, 4, 5, 7, 9, 12]) {
      const thickness = 2 * half + 1;
      for (let row = half + 2; row < height - half - 2; row += 2) {
        const top = (row - half) * width;
        const bottom = (row + half + 1) * width;
        for (let x = 0; x < width; x++) band[x] = solid[bottom + x] - solid[top + x];
        let start = 3;
        let previousStart = -1;
        let left = -1;
        let sum = band[0] + band[1] + band[2] + band[3] + band[4] + band[5];
        for (let x = 3; x <= width - 4; x++) {
          sum += band[x + 3];
          const wall = sum >= .80 * thickness * 7;
          sum -= band[x - 3];
          if (wall) continue;
          const right = start;
          const flank = x - start;
          start = x + 1;
          if (flank < 5) continue;
          const before = left - previousStart;
          previousStart = right;
          const gap = right - left;
          const gapStart = left;
          left = x;
          if (gapStart < 0 || gap < Math.max(18, thickness * 1.85) || gap > Math.min(235, width * .43)) continue;
          const from = gapStart + Math.round(gap * .16);
          const to = right - Math.round(gap * .16);
          let density = 0;
          for (let col = from; col < to; col++) density += band[col];
          density /= (to - from) * thickness;
          if (density > .63) continue;
          const trace = tracks(ink, width, row, from, to, half);
          const center = (gapStart + right) / 2;
          const convert = (x, y) => vertical ? [y / scale, x / scale] : [x / scale, y / scale];
          const [cx, cy] = convert(center, row);
          const bounds = [...convert(gapStart, row - half), ...convert(right, row + half)];
          const anchor = Math.min(before, flank);
          const longest = Math.max(before, flank);
          const location = { x: cx, y: cy, bounds, vertical, anchor, gap, thickness, trace };
          if (trace.lines >= 2 && density >= .11 && trace.strongest >= .83 && longest >= 13) {
            const score = trace.strongest + trace.separation / thickness + Math.min(.25, longest / 140) - gap * .0016;
            found.push({ ...location, kind: 'window', score });
          }
          if (density < .22 && trace.lines <= 1 && anchor >= 8) {
            const leaf = leafCoverage(ink, width, height, row, gapStart, right);
            const score = Math.min(anchor, 28) / 28 + Math.min(thickness, 10) / 10 + leaf / 7 - density;
            const widerTrack = gap >= 75 && row >= half + 9 && row < height - half - 9
              ? tracks(ink, width, row, from, to, half + 7).strongest : trace.strongest;
            const straight = gap >= 30 && gap <= 115
              ? straightLeaf(strokes, width, height, row, gapStart, right) : 0;
            const treads = straight >= .73 && stairTreads(strokes, width, height, row, gapStart, right);
            found.push({ ...location, kind: 'door', score, leaf, widerTrack, straight, treads });
          }
        }
      }
    }
    return found;
  }

  function scan(canvas) {
    const { ink, strokes, width, height, scale } = readWalls(canvas);
    const transposed = new Uint8Array(ink.length);
    const transposedStrokes = new Uint8Array(ink.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        transposed[x * height + y] = ink[y * width + x];
        transposedStrokes[x * height + y] = strokes[y * width + x];
      }
    }
    return [
      ...findGaps(ink, strokes, width, height, scale, false),
      ...findGaps(transposed, transposedStrokes, height, width, scale, true),
    ];
  }

  function distinct(items, radius) {
    const unique = [];
    for (const item of items) {
      if (!unique.some(prior => distance(prior, item) < radius)) unique.push(item);
    }
    return unique;
  }

  function typicalGap(items) {
    const widths = items.map(item => item.gap).sort((a, b) => a - b);
    return widths[Math.floor(widths.length / 2)];
  }

  function refine(suggestions, wallCandidates, image, paper, swingAgreement) {
    const diagonal = Math.hypot(image.width, image.height);
    const near = (a, b, fraction = .017) => distance(a, b) < diagonal * fraction;
    const supporting = (item, candidates) => candidates.some(candidate => near(item, candidate));
    const doors = suggestions.filter(item => item.kind === 'door');
    const windows = suggestions.filter(item => item.kind === 'window');
    const gaps = wallCandidates.filter(item => item.kind === 'door');
    const tracks = wallCandidates.filter(item => item.kind === 'window');
    const supportedWindows = windows.filter(item => supporting(item, tracks));
    const catalogTracks = distinct(tracks.filter(item => item.anchor >= 6 && item.score >= 1.55)
      .sort((a, b) => b.score - a.score), diagonal * .019);

    // Printed catalogs use thick solid jambs with parallel window strokes.
    if (catalogTracks.length >= 5 && supportedWindows.length >= 4) {
      const reviewWindows = swingAgreement ? windows : distinct([...supportedWindows, ...catalogTracks.filter(item =>
        item.anchor >= 8 && item.gap < 100 && item.score >= 1.78)], diagonal * .019);
      const leafRank = item => item.straight + .002 * Math.min(25, item.anchor);
      const angled = gaps.filter(item => item.straight >= .73 && !item.treads &&
        ![...windows, ...reviewWindows].some(window => near(window, item, .024)));
      angled.sort((a, b) => leafRank(b) - leafRank(a));
      const strong = distinct(angled.filter(item => item.straight >= .83), diagonal * .019);
      // Repeated leaf symbols across a sheet distinguish this drafting convention
      // from plans that use round swings or draw doorways as bare wall gaps.
      if (strong.length >= 3 && (!swingAgreement || strong.length >= doors.length * .65)) {
        const typical = typicalGap(strong);
        const normalWidth = item => item.gap >= typical * .65 && item.gap <= typical * 1.38;
        const corroborated = angled.filter(item => item.trace.lines === 0 &&
          doors.some(door => near(door, item, .019)));
        const reviewDoors = distinct([...strong, ...corroborated].filter(normalWidth), diagonal * .019);
        return [...reviewDoors, ...reviewWindows];
      }
      if (swingAgreement) return suggestions;
      const supportedDoors = [];
      for (const door of doors) {
        let closest = null;
        for (const gap of gaps) {
          if (!near(door, gap)) continue;
          if (!closest || distance(door, gap) < distance(door, closest)) closest = gap;
        }
        if (closest && !reviewWindows.some(window => near(window, closest, .015))) supportedDoors.push(closest);
      }
      const newDoors = gaps.filter(item => {
        if (item.gap < 36 || item.gap > 108 || item.anchor < 12) return false;
        if (item.leaf < 6 && !(item.gap <= 72 && item.anchor >= 17 && item.trace.lines === 0)) return false;
        return !reviewWindows.some(window => near(window, item, .020));
      }).sort((a, b) => b.score - a.score);
      const unique = distinct([...supportedDoors, ...newDoors], diagonal * .019);
      if (supportedDoors.length < 7) return [...unique, ...reviewWindows];
      const typical = typicalGap(distinct(supportedDoors, diagonal * .019));
      const consistent = unique.filter(item => item.gap >= typical * .79 &&
        (item.gap <= typical * 1.34 || (item.gap <= typical * 2.1 && item.anchor >= 17 && item.trace.lines === 0)));
      return [...consistent, ...reviewWindows];
    }

    // On strongly tinted sheets, favor coherent spans when the model returns
    // scattered window suggestions along hatched wall strokes.
    if (!swingAgreement && paper.tinted && windows.length > 5 && supportedWindows.length < windows.length * .6) {
      const outside = item => {
        const across = item.vertical ? image.width : image.height;
        const coordinate = item.vertical ? item.x : item.y;
        return coordinate < across * .13 || coordinate > across * .87;
      };
      const longTracks = tracks.filter(item => outside(item) && span(item) > diagonal * .078);
      const broadThresholds = gaps.filter(item => outside(item) && item.widerTrack >= .88 &&
        span(item) > diagonal * .078);
      const confirmed = windows.filter(item => supporting(item, [...longTracks, ...broadThresholds]));
      const extraWindows = [...longTracks, ...broadThresholds].filter(item =>
        !doors.some(door => near(door, item, .032))).map(item => ({ ...item, kind: 'window' }));
      const reviewWindows = distinct([...confirmed, ...extraWindows], diagonal * .022);
      if (!reviewWindows.length) return suggestions;
      const wideInterior = gaps.filter(item => !outside(item) && span(item) > diagonal * .092);
      const supportedDoors = doors.filter(item => outside(item)
        ? gaps.some(gap => outside(gap) && span(gap) > diagonal * .077 && near(item, gap, .034))
        : supporting(item, gaps));
      const reviewDoors = distinct([...supportedDoors, ...wideInterior.sort((a, b) => b.score - a.score)]
        .filter(item => !reviewWindows.some(window => near(window, item, .021))), diagonal * .023);
      return [...reviewDoors, ...reviewWindows];
    }
    return suggestions;
  }

  return { scan, refine };
})();
