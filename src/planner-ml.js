const openingDetector = (() => {
  const inputSize = 512;
  const classes = ['door', 'window'];
  const mean = [0.485, 0.456, 0.406];
  const deviation = [0.229, 0.224, 0.225];
  let sessionPromise;

  async function loadSession() {
    const bundle = JSON.parse(document.getElementById('ml-bundle').textContent);
    async function bytes(name) {
      const encoded = bundle[name];
      if (!encoded) throw new Error(`Missing model resource: ${name}`);
      const compressedBytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) :
        Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
      const compressed = new Blob([compressedBytes]);
      const stream = compressed.stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    const [module, wasm, weights] = await Promise.all(['runtime', 'wasm', 'model'].map(bytes));
    const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
    try {
      const ort = await import(url);
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmBinary = wasm;
      const session = await ort.InferenceSession.create(weights, {
        executionProviders: ['wasm'], graphOptimizationLevel: 'all',
      });
      return { ort, session };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function load() {
    sessionPromise ??= loadSession().catch(error => {
      sessionPromise = null;
      throw error;
    });
    return sessionPromise;
  }

  function preprocess(source, region, resolution) {
    const scale = resolution / Math.max(region.width, region.height);
    const width = Math.max(1, Math.round(region.width * scale));
    const height = Math.max(1, Math.round(region.height * scale));
    const paddedWidth = Math.ceil(width / 32) * 32;
    const paddedHeight = Math.ceil(height / 32) * 32;
    const canvas = document.createElement('canvas');
    canvas.width = paddedWidth;
    canvas.height = paddedHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, paddedWidth, paddedHeight);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, paddedWidth, paddedHeight);
    const plane = paddedWidth * paddedHeight;
    const tensor = new Float32Array(3 * plane);
    for (let channel = 0; channel < 3; channel++) {
      for (let i = 0; i < plane; i++) {
        tensor[channel * plane + i] = (data[4 * i + channel] / 255 - mean[channel]) / deviation[channel];
      }
    }
    return { width, height, paddedWidth, paddedHeight, tensor };
  }

  function components(output, size, region, image) {
    const { width, height, paddedWidth, paddedHeight } = size;
    const plane = paddedWidth * paddedHeight;
    const labels = new Uint8Array(width * height);
    const logits = output.data;
    if (logits.length !== 5 * plane) throw new Error('Unexpected segmentation dimensions');

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * paddedWidth + x;
        let best = 0;
        for (let k = 1; k < 5; k++) if (logits[k * plane + index] > logits[best * plane + index]) best = k;
        if (best >= 3) labels[y * width + x] = best;
      }
    }

    const hits = [];
    const queue = new Int32Array(width * height);
    for (let i = 0; i < labels.length; i++) {
      const kind = labels[i];
      if (!kind) continue;
      let end = 1;
      queue[0] = i;
      labels[i] = 0;
      let left = width;
      let right = 0;
      let top = height;
      let bottom = 0;
      let totalConfidence = 0;

      for (let j = 0; j < end; j++) {
        const pixel = queue[j];
        const x = pixel % width;
        const y = Math.floor(pixel / width);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);

        const index = y * paddedWidth + x;
        const best = logits[kind * plane + index];
        let denominator = 0;
        for (let k = 0; k < 5; k++) denominator += Math.exp(logits[k * plane + index] - best);
        totalConfidence += 1 / denominator;

        for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
            const adjacent = ny * width + nx;
            if (labels[adjacent] !== kind) continue;
            labels[adjacent] = 0;
            queue[end++] = adjacent;
          }
        }
      }

      const confidence = totalConfidence / end;
      if (end < (kind === 3 ? 18 : 14) || Math.max(right - left, bottom - top) < 5 || confidence < 0.49) continue;
      const clipped = (left < 2 && region.x > 0) || (top < 2 && region.y > 0) ||
        (right >= width - 2 && region.x + region.width < image.width) ||
        (bottom >= height - 2 && region.y + region.height < image.height);
      if (clipped) continue;

      const bounds = [
        region.x + left * region.width / width, region.y + top * region.height / height,
        region.x + (right + 1) * region.width / width, region.y + (bottom + 1) * region.height / height,
      ];
      hits.push({ kind: classes[kind - 3], bounds, confidence });
    }
    return hits;
  }

  function duplicates(a, b) {
    const [l1, t1, r1, b1] = a.bounds;
    const [l2, t2, r2, b2] = b.bounds;
    const area1 = (r1 - l1) * (b1 - t1);
    const area2 = (r2 - l2) * (b2 - t2);
    const intersection = Math.max(0, Math.min(r1, r2) - Math.max(l1, l2)) *
      Math.max(0, Math.min(b1, b2) - Math.max(t1, t2));
    if (intersection / Math.min(area1, area2) > 0.54) return true;

    const dx = Math.abs((l1 + r1 - l2 - r2) / 2);
    const dy = Math.abs((t1 + b1 - t2 - b2) / 2);
    const minor = Math.min(Math.min(r1 - l1, b1 - t1), Math.min(r2 - l2, b2 - t2));
    return a.kind === b.kind && Math.hypot(dx, dy) < Math.max(4, 0.7 * minor);
  }

  async function scanRaster(image, isActive, resolution = inputSize) {
    const { ort, session } = await load();
    const regions = [{ x: 0, y: 0, width: image.width, height: image.height }];
    if (Math.max(image.width, image.height) >= 850 && Math.min(image.width, image.height) >= 300) {
      const width = Math.ceil(image.width * .62);
      const height = Math.ceil(image.height * .62);
      for (const y of [0, image.height - height]) {
        for (const x of [0, image.width - width]) regions.push({ x, y, width, height });
      }
    }

    const hits = [];
    for (const [viewIndex, region] of regions.entries()) {
      await new Promise(resolve => setTimeout(resolve, 16));
      if (!isActive()) return [];
      const view = preprocess(image, region, resolution);
      const input = new ort.Tensor('float32', view.tensor, [1, 3, view.paddedHeight, view.paddedWidth]);
      const result = await session.run({ [session.inputNames[0]]: input });
      const output = result[session.outputNames[0]];
      try {
        hits.push(...components(output, view, region, image).map(hit => ({ ...hit, viewIndex })));
      } finally {
        input.dispose();
        output.dispose();
      }
    }
    const retained = [];
    hits.sort((a, b) => b.confidence - a.confidence);
    for (const hit of hits) {
      const prior = retained.find(item => duplicates(hit, item));
      if (!prior) retained.push({ ...hit, views: new Set([hit.viewIndex]) });
      else if (prior.kind === hit.kind) prior.views.add(hit.viewIndex);
    }
    return retained.map(({ kind, bounds, confidence, views }) => ({
      kind, bounds, confidence, support: views.size, whole: views.has(0),
      x: (bounds[0] + bounds[2]) / 2,
      y: (bounds[1] + bounds[3]) / 2,
    }));
  }

  function transformView(image, view) {
    const { width, height } = image;
    if (view === 'original') return { raster: image, position: (x, y) => [x, y] };

    const raster = document.createElement('canvas');
    const quarterTurn = view === 'right' || view === 'left';
    raster.width = quarterTurn ? height : width;
    raster.height = quarterTurn ? width : height;
    const ctx = raster.getContext('2d');
    let position;
    if (view === 'mirror') {
      ctx.setTransform(-1, 0, 0, 1, width, 0);
      position = (x, y) => [width - x, y];
    } else if (view === 'right') {
      ctx.setTransform(0, 1, -1, 0, height, 0);
      position = (x, y) => [y, height - x];
    } else if (view === 'left') {
      ctx.setTransform(0, -1, 1, 0, 0, width);
      position = (x, y) => [width - y, x];
    } else {
      ctx.setTransform(-1, 0, 0, -1, width, height);
      position = (x, y) => [width - x, height - y];
    }
    ctx.drawImage(image, 0, 0);
    return { raster, position };
  }

  const dimensions = item => [item.bounds[2] - item.bounds[0], item.bounds[3] - item.bounds[1]];
  const aspect = item => Math.max(...dimensions(item)) / Math.max(1, Math.min(...dimensions(item)));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function clusters(views, kind, radius) {
    const candidates = views.flatMap((view, index) => view
      .filter(item => item.kind === kind && item.confidence >= .60)
      .map(item => ({ ...item, pass: index })));
    const rank = item => item.confidence + .025 * Math.min(3, item.support);
    candidates.sort((a, b) => rank(b) - rank(a));
    const groups = [];
    for (const item of candidates) {
      let nearest = null;
      let best = radius;
      for (const group of groups) {
        const gap = distance(item, group[0]);
        if (gap <= best) {
          nearest = group;
          best = gap;
        }
      }
      if (!nearest) groups.push([item]);
      else if (!nearest.some(member => member.pass === item.pass)) nearest.push(item);
    }
    return groups.map(group => {
      const lead = group[0];
      const x = group.reduce((total, item) => total + item.x, 0) / group.length;
      const y = group.reduce((total, item) => total + item.y, 0) / group.length;
      const delta = [x - lead.x, y - lead.y];
      return { ...lead, x, y, votes: group.length,
        bounds: lead.bounds.map((value, index) => value + delta[index % 2]) };
    });
  }

  async function scanSketch(image, prepared, isActive, onProgress) {
    const { canvas, sourcePoint, digital, deskewed } = prepared;
    // Four complementary views are enough to confirm windows. Extra orientations
    // give rotated and partly occluded door swings a second chance to agree.
    const passes = [
      ['original', 512], ['mirror', 512], ['original', 704], ['right', 704],
      ['right', 512], ['half', 512], ['left', 512], ['mirror', 704],
    ];
    const views = [];
    for (const [index, [orientation, resolution]] of passes.entries()) {
      if (!isActive()) return { suggestions: [] };
      onProgress?.(index + 1, passes.length);
      const { raster, position } = transformView(digital, orientation);
      const originalPoint = (x, y) => {
        const point = position(x, y);
        return deskewed ? sourcePoint(...point) : point;
      };
      const result = await scanRaster(raster, isActive, resolution);
      views.push(result.map(item => sketchImage.toOriginal(item, originalPoint, image)).filter(Boolean));
    }
    if (!isActive()) return { suggestions: [] };
    const diagonal = Math.hypot(image.width, image.height);
    const agreedWindows = clusters(views.slice(0, 4), 'window', diagonal * .013).filter(item =>
      item.votes >= 4 && item.confidence >= .85 && aspect(item) >= 1.5);
    const arcs = (await sketchImage.findSwingDoors(canvas, isActive))
      .map(item => sketchImage.toOriginal(item, sourcePoint, image)).filter(Boolean);
    const singles = arcs.filter(item => !item.paired);
    const near = (a, b, fraction) => distance(a, b) < diagonal * fraction;
    const doorClusters = clusters(views, 'door', diagonal * .015);
    const swings = doorClusters.filter(item => {
      const agrees = (item.votes >= 4 && aspect(item) >= 2) || (item.votes >= 6 && aspect(item) >= 1.6);
      return agrees && item.confidence >= .80 && singles.some(arc => near(item, arc, .014)) &&
        !agreedWindows.some(window => near(item, window, .013));
    });

    const pairs = [];
    for (const candidate of arcs.filter(item => item.paired && item.score >= 38)) {
      if (![...swings, ...pairs, ...agreedWindows].some(item => near(item, candidate, .020))) pairs.push(candidate);
    }
    const isLeafFragment = item => pairs.some(pair => {
      const [left, top, right, bottom] = pair.bounds;
      const margin = diagonal * .006;
      return item.x >= left - margin && item.x <= right + margin && item.y >= top - margin && item.y <= bottom + margin;
    });
    const doors = [...swings.filter(item => !isLeafFragment(item)), ...pairs];

    // A door may have no visible swing. Require stronger agreement for those
    // candidates and keep them within the area supported by other openings.
    const landmarks = [...doors, ...agreedWindows];
    if (landmarks.length >= 4) {
      const xs = landmarks.map(item => item.x);
      const ys = landmarks.map(item => item.y);
      const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      for (const candidate of doorClusters) {
        if (candidate.votes < 7 || candidate.confidence < .85 || aspect(candidate) < 2.6) continue;
        if (candidate.x < left || candidate.x > right || candidate.y < top || candidate.y > bottom) continue;
        if (isLeafFragment(candidate) || [...doors, ...agreedWindows].some(item => near(item, candidate, .016))) continue;
        doors.push(candidate);
      }
    }
    for (const candidate of singles.filter(item => item.score >= 35 && Math.max(...dimensions(item)) >= diagonal * .04)) {
      if (![...doors, ...agreedWindows].some(item => near(item, candidate, .016))) doors.push(candidate);
    }
    // Keep unmatched original window suggestions on unfamiliar drafting styles
    // when the stronger agreement rule would leave the review queue empty.
    const windows = agreedWindows.length ? agreedWindows : views[0].filter(item => item.kind === 'window' &&
      item.confidence >= .72 && aspect(item) >= 1.5 && !doors.some(door => near(item, door, .013)));
    const suggestions = [...doors, ...windows].map(({ kind, x, y, bounds }) => ({
      kind, x, y, bounds: bounds.map((value, index) =>
        Math.max(0, Math.min(value, index % 2 === 0 ? image.width : image.height))),
    }));
    return { suggestions, swingAgreement: swings.length + pairs.length >= 5 && agreedWindows.length >= 4 };
  }

  async function scan(image, isActive, mode = 'auto', onProgress) {
    const paper = mode === 'original' ? { enhanced: false, printed: false } : sketchImage.paperProfile(image);
    const enhanced = mode === 'sketch' || paper.enhanced;
    const prepared = enhanced || paper.printed ? sketchImage.prepare(image) : null;
    const { suggestions, swingAgreement } = enhanced
      ? await scanSketch(image, prepared, isActive, onProgress)
      : { suggestions: await scanRaster(image, isActive) };
    // Colored room fills can resemble ink strokes after paper normalization.
    // Keep the multi-view result when visible swing arcs already agree.
    if (!isActive() || !paper.printed || (swingAgreement && paper.colorAnnotations)) return { enhanced, suggestions };
    const { canvas, sourcePoint } = prepared;
    const candidates = wallOpenings.scan(canvas).map(item => sketchImage.toOriginal(item, sourcePoint, image)).filter(Boolean);
    const revised = wallOpenings.refine(suggestions, candidates, image, paper, swingAgreement);
    return {
      enhanced: enhanced || revised !== suggestions,
      suggestions: revised.map(({ kind, x, y, bounds }) => ({ kind, x, y, bounds })),
    };
  }

  return { scan };
})();
