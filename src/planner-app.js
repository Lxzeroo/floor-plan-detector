const byId = id => document.getElementById(id);
const stage = byId('map-stage');
const scroller = byId('map-scroll');
const canvas = byId('map');
const markers = byId('markers');
const state = {
  project: planner.example(), image: null, tool: 'select', selected: null,
  anchor: null, scalePoint: null, zoom: 1, dirty: false, busy: false, printReady: false,
  detection: { status: 'idle' },
};

const instructions = {
  select: 'Select a marker to review, move, or remove it.',
  door: 'Click a doorway, then verify it in the Review panel.',
  window: 'Click a window, then verify its location in the Review panel.',
  exit: 'Click a designated exit, then verify it in the Review panel.',
  junction: 'Click along a corridor to mark a walkable point or bend.',
  link: 'Select two markers with a clear, straight walking path between them.',
  start: 'Select a marker or place a start point and connect it to a walkable path.',
  scale: 'Click the first endpoint of a known distance.',
  move: 'Click the new location for the selected marker.',
};

function make(tag, text = '', className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, action, className = 'button small') {
  const element = make('button', text, className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function notify(message = '', error = false) {
  const box = byId('notice');
  box.hidden = !message;
  box.textContent = message;
  box.classList.toggle('error', error);
}

const getNode = id => state.project.nodes.find(node => node.id === id);
const route = () => planner.route(state.project, state.project.startId);
const pending = node => node.kind !== 'junction' && !node.verified;
const kindNames = { junction: 'Point', door: 'Door', window: 'Window', exit: 'Exit' };

function nodeStatus(node) {
  if (pending(node)) return 'Needs review';
  if (node.blocked) return 'Blocked in drill';
  return node.kind === 'junction' ? 'Walkable point' : 'Verified';
}

function distanceLabel(result) {
  const factor = state.project.metersPerUnit;
  if (factor === null) return 'Scale needed for metres';
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(result.distance * factor)} m`;
}

function updateMapSize() {
  const { width, height } = state.project.background;
  const fit = Math.min(scroller.clientWidth, Math.min(innerHeight * 0.61, 680) * width / height);
  const displayWidth = Math.max(1, fit * state.zoom);
  stage.style.width = `${displayWidth}px`;
  stage.style.height = `${displayWidth * height / width}px`;
  scroller.style.justifyItems = displayWidth > scroller.clientWidth ? 'start' : 'center';
  const ratio = Math.min(window.devicePixelRatio || 1, 2, 3200 / Math.max(displayWidth, displayWidth * height / width));
  canvas.width = Math.max(1, Math.round(displayWidth * ratio));
  canvas.height = Math.max(1, Math.round(displayWidth * height / width * ratio));
}

function updateCanvas(result = route()) {
  const scene = state.project.background;
  const unit = scene.width / Math.max(1, stage.clientWidth);
  drawPlan(canvas, state.project, state.image, result, { unit, scalePoint: state.scalePoint });
}

function nodeGlyph(node, startsHere) {
  if (startsHere) return 'S';
  if (node.blocked) return '×';
  if (node.kind === 'exit') return 'E';
  if (node.kind === 'door') return 'D';
  if (node.kind === 'window') return 'W';
  return '';
}

function updateMarkers() {
  const existing = new Map([...markers.children].map(element => [element.dataset.id, element]));
  const { width, height } = state.project.background;
  for (const node of state.project.nodes) {
    const startsHere = node.id === state.project.startId;
    let element = existing.get(node.id);
    if (!element) {
      element = make('button', '', 'marker');
      element.type = 'button';
      element.dataset.id = node.id;
      element.append(make('span'), make('span', '', 'marker-label'));
      markers.append(element);
    }
    existing.delete(node.id);
    element.dataset.kind = node.kind;
    element.dataset.state = node.blocked ? 'blocked' : pending(node) ? 'pending' : 'verified';
    element.dataset.start = String(startsHere);
    element.dataset.edge = node.x / width < 0.13 ? 'left' : node.x / width > 0.87 ? 'right' : '';
    element.dataset.edgeY = node.y / height > 0.91 ? 'bottom' : '';
    element.classList.toggle('selected', [state.selected, state.anchor].includes(node.id));
    element.style.left = `${100 * node.x / width}%`;
    element.style.top = `${100 * node.y / height}%`;
    element.firstElementChild.textContent = nodeGlyph(node, startsHere);
    const label = element.lastElementChild;
    label.textContent = startsHere ? 'You are here' : node.label;
    label.hidden = !startsHere && node.kind !== 'exit';
    element.title = `${node.label} · ${nodeStatus(node)}`;
    element.setAttribute('aria-label', `${node.label}, ${nodeStatus(node)}${startsHere ? ', start point' : ''}`);
  }
  for (const element of existing.values()) element.remove();
}

function renderRoute(result) {
  const container = byId('route-summary');
  const badge = byId('route-badge');
  const { project } = state;
  const blocked = project.nodes.filter(node => node.blocked);
  const hasStart = !!project.startId;
  badge.textContent = blocked.length ? 'Blocked-exit drill' : result ? 'Available' : 'Draft';
  badge.dataset.tone = blocked.length ? 'warning' : result ? 'green' : '';

  const summary = make('div', '', result || !hasStart ? 'route-result' : 'route-result error');
  if (result) {
    const from = getNode(project.startId).label;
    summary.append(make('strong', result.exit.label), make('p', `${from} · ${distanceLabel(result)}`));
  } else if (hasStart) {
    summary.append(make('strong', 'No verified route available'),
      make('p', 'Check the connections and confirm an exit is open and verified.'));
  } else {
    summary.append(make('strong', 'Set a start point'),
      make('p', 'Use Start to select or place the “You are here” marker.'));
  }
  container.replaceChildren(summary);
}

function toggleBlock(node) {
  if (node.kind !== 'exit' || !node.verified) return;
  node.blocked = !node.blocked;
  changed();
  byId('exit-list').querySelector(`[data-exit-action="${node.id}"]`)?.focus({ preventScroll: true });
}

function renderExits() {
  const exits = state.project.nodes.filter(node => node.kind === 'exit');
  const container = byId('exit-list');
  const rows = make('div', '', 'rows');
  byId('restore').hidden = exits.every(node => !node.blocked);
  for (const node of exits) {
    const row = make('div', '', 'exit-row');
    const pick = button('', () => selectNode(node.id), 'exit-pick');
    pick.append(make('i', '', `status-dot ${node.blocked ? 'blocked' : pending(node) ? 'pending' : ''}`));
    const text = make('span');
    text.append(make('strong', node.label, 'row-title'), make('span', nodeStatus(node), 'row-subtitle'));
    pick.append(text);
    const action = pending(node) ? button('Review', () => selectNode(node.id), 'button row-action') :
      button(node.blocked ? 'Unblock' : 'Block', () => toggleBlock(node), 'button row-action');
    action.dataset.exitAction = node.id;
    action.setAttribute('aria-label', `${action.textContent} ${node.label}`);
    row.append(pick, action);
    rows.append(row);
  }
  const hasDoors = state.project.nodes.some(node => node.kind === 'door');
  const empty = hasDoors ? 'Select a door and choose Confirm as exit if the site plan designates it.' :
    'Use the Exit tool to mark a designated exit.';
  container.replaceChildren(exits.length ? rows : make('p', empty, 'muted'));
}

function selectNode(id) {
  state.selected = id;
  setTool('select');
}

function removeSelected(node) {
  const { project } = state;
  project.nodes = project.nodes.filter(point => point.id !== node.id);
  project.links = project.links.filter(link => !link.includes(node.id));
  if (project.startId === node.id) project.startId = null;
  state.selected = null;
  changed();
}

function defaultName(kind) {
  const names = new Set(state.project.nodes.map(node => node.label));
  let number = 1;
  while (names.has(`${kindNames[kind]} ${number}`)) number++;
  return `${kindNames[kind]} ${number}`;
}

function reclassify(node, kind, verified = false) {
  const oldName = kindNames[node.kind];
  if (new RegExp(`^${oldName} \\d+$`).test(node.label)) node.label = defaultName(kind);
  node.kind = kind;
  node.verified = verified;
  node.blocked = false;
  if (kind === 'window') state.project.links = state.project.links.filter(link => !link.includes(node.id));
  if (state.project.startId === node.id && !planner.canStart(node)) state.project.startId = null;
  changed();
}

function renderDetection() {
  const { status, doors, windows, enhanced, progress } = state.detection;
  const detect = byId('detect');
  detect.hidden = status !== 'idle' && status !== 'failed';
  detect.disabled = state.busy;
  detect.textContent = status === 'failed' ? 'Retry detection' : 'Detect doors and windows';
  const messages = {
    running: progress ? `Scanning sketch view ${progress} on this device…` : 'Scanning for doors and windows on this device…',
    complete: doors || windows ? `Suggested ${doors} ${doors === 1 ? 'door' : 'doors'} and ${windows} ${windows === 1 ? 'window' : 'windows'}. Review each marker and add any missed symbols.` :
      'No additional symbols suggested. You can mark doors and windows by hand.',
    failed: 'Detection could not finish. You can retry or mark symbols by hand.',
  };
  const message = `${messages[status] || ''}${status === 'complete' && enhanced ? ' Hand-drawn enhancement applied.' : ''}`;
  if (byId('detection-message').textContent !== message) byId('detection-message').textContent = message;
}

async function detectOpenings() {
  if (state.detection.status === 'running') return;
  const project = state.project;
  const { width, height } = project.background;
  let raster = state.image;
  if (!raster || raster.tagName === 'IMG') {
    raster = make('canvas');
    raster.width = width;
    raster.height = height;
    drawPlan(raster, { ...project, nodes: [], links: [] }, state.image, null);
  }
  state.detection = { status: 'running' };
  renderDetection();
  try {
    const mode = byId('scan-mode').value;
    const isActive = () => state.project === project;
    const { suggestions, enhanced } = await openingDetector.scan(raster, isActive, mode, (view, total) => {
      if (!isActive()) return;
      state.detection.progress = `${view} of ${total}`;
      renderDetection();
    });
    if (state.project !== project) return;
    const count = { door: 0, window: 0 };
    for (const suggestion of suggestions) {
      if (project.nodes.length >= 2000) break;
      const { kind, x, y, bounds } = suggestion;
      const [left, top, right, bottom] = bounds;
      const isMapped = project.nodes.some(node => (node.kind === kind || (kind === 'door' && node.kind === 'exit')) &&
        (Math.hypot(node.x - x, node.y - y) < 5 ||
          (node.x >= left - 3 && node.x <= right + 3 && node.y >= top - 3 && node.y <= bottom + 3)));
      if (isMapped) continue;
      const node = addNode(kind, { x, y });
      node.source = 'model';
      node.bounds = bounds;
      count[kind]++;
    }
    state.detection = { status: 'complete', doors: count.door, windows: count.window, enhanced };
    render(true);
  } catch (error) {
    if (state.project !== project) return;
    console.error('Floor plan detection failed', error);
    state.detection = { status: 'failed' };
    renderDetection();
  }
}

function renderInspector(preserveDraft = false) {
  const container = byId('inspector');
  const waiting = state.project.nodes.filter(pending);
  const badge = byId('pending-count');
  badge.textContent = `${waiting.length} pending`;
  badge.dataset.tone = waiting.length ? 'warning' : 'green';
  if (preserveDraft && document.activeElement?.matches('#inspector input')) return;
  const node = getNode(state.selected);
  if (!node) {
    const list = make('div', '', 'review-list');
    for (const item of waiting) {
      const row = make('div', '', 'review-row');
      const name = make('div');
      name.append(make('span', item.label, 'row-title'));
      if (item.source === 'model') name.append(make('span', 'ML suggestion', 'row-subtitle'));
      const review = button('Review', () => selectNode(item.id));
      review.setAttribute('aria-label', `Review ${item.label}`);
      row.append(name, review);
      list.append(row);
    }
    container.replaceChildren(waiting.length ? list : make('p', 'Select a marker on the plan to edit it.', 'muted'));
    return;
  }

  const fields = make('div', '', 'inspector-fields');
  const rename = make('form', '', 'rename-form');
  const label = make('label', `${kindNames[node.kind]} name`);
  const input = make('input');
  input.type = 'text';
  input.maxLength = 60;
  input.required = true;
  input.value = node.label;
  rename.addEventListener('submit', event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) {
      input.value = node.label;
      return;
    }
    node.label = name;
    changed();
  });
  label.append(input);
  const renameButton = make('button', 'Rename', 'button small');
  renameButton.type = 'submit';
  rename.append(label, renameButton);
  const status = make('p', `${nodeStatus(node)}${node.source === 'model' && !node.verified ? ' · ML suggestion' : ''}`, 'muted');
  const actions = make('div', '', 'inspector-actions');
  if (node.kind !== 'junction') {
    actions.append(button(node.verified ? 'Mark unverified' : `Verify ${node.kind}`, () => {
      node.verified = !node.verified;
      if (!node.verified) node.blocked = false;
      changed();
    }, node.verified ? 'button' : 'button dark'));
  }
  if (node.kind === 'door') {
    actions.append(button('Confirm as exit', () => reclassify(node, 'exit', true), 'button'));
    actions.append(button('Change to window', () => reclassify(node, 'window'), 'quiet'));
  }
  if (node.kind === 'window' || node.kind === 'exit') {
    actions.append(button('Change to door', () => reclassify(node, 'door'), 'quiet'));
  }
  actions.append(button('Move', () => setTool('move'), 'button'));
  actions.append(button(node.source === 'model' && !node.verified ? 'Dismiss suggestion' : 'Remove', () => removeSelected(node), 'quiet danger'));
  if (waiting.length) actions.append(button('View pending markers', () => selectNode(null), 'quiet'));
  if (state.project.startId === node.id) {
    actions.append(button('Clear start', () => {
      state.project.startId = null;
      changed();
    }, 'quiet'));
  }
  const connected = state.project.links.filter(link => link.includes(node.id));
  const connections = make('details');
  connections.open = container.querySelector('details')?.open || false;
  connections.append(make('summary', `Connections (${connected.length})`, 'muted'));
  for (const link of connected) {
    const other = getNode(link.find(id => id !== node.id));
    const row = make('div', '', 'connection-row');
    row.append(make('span', other.label, 'muted'), button('Remove link', () => {
      state.project.links = state.project.links.filter(candidate => candidate !== link);
      changed();
    }, 'quiet small'));
    connections.append(row);
  }
  fields.append(rename, status, actions);
  if (node.kind === 'door') fields.append(make('p', 'Confirm an exit only after checking its designation on the site plan.', 'muted'));
  if (node.kind !== 'window') fields.append(connections);
  container.replaceChildren(fields);
}

function render(preserveDraft = false) {
  const result = route();
  const { project } = state;
  byId('floor-title').textContent = project.title;
  byId('floor-source').textContent = project.source;
  byId('source-badge').textContent = project.background.type === 'sample' ? 'Sample plan' : 'Imported plan';
  byId('zoom-fit').textContent = `${Math.round(state.zoom * 100)}%`;
  byId('zoom-in').disabled = state.zoom >= 4;
  byId('zoom-out').disabled = state.zoom <= 1;
  stage.dataset.tool = state.tool;
  for (const tool of document.querySelectorAll('[data-tool]:is(button)')) {
    tool.setAttribute('aria-pressed', String(tool.dataset.tool === state.tool));
  }
  let hint = instructions[state.tool];
  if (state.tool === 'link' && state.anchor) hint = `From ${getNode(state.anchor).label}. Select the other marker.`;
  if (state.tool === 'scale' && state.scalePoint) hint = 'Click the second endpoint of the known distance.';
  byId('tool-hint').textContent = hint;
  updateMarkers();
  updateCanvas(result);
  renderRoute(result);
  renderExits();
  renderDetection();
  renderInspector(preserveDraft);
  state.printReady = false;
}

function changed() {
  state.dirty = true;
  render();
}

function setTool(tool) {
  state.tool = tool;
  state.anchor = null;
  state.scalePoint = null;
  notify();
  render();
}

function pointAtEvent(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * state.project.background.width / rect.width,
    y: (event.clientY - rect.top) * state.project.background.height / rect.height,
  };
}

function addNode(kind, point, label) {
  const id = globalThis.crypto?.randomUUID?.() ?? `point-${Date.now()}-${state.project.nodes.length}`;
  const node = { id, kind, label: label || defaultName(kind), ...point, verified: kind === 'junction', blocked: false };
  state.project.nodes.push(node);
  return node;
}

function connect(node) {
  if (node.kind === 'window') {
    notify('Choose a doorway, exit, or walkable point for a connection.', true);
    return;
  }
  if (!state.anchor || state.anchor === node.id) {
    state.anchor = state.anchor ? null : node.id;
    render();
    return;
  }
  const { links } = state.project;
  const key = planner.edgeKey(state.anchor, node.id);
  const duplicate = links.some(link => planner.edgeKey(...link) === key);
  if (!duplicate) links.push([state.anchor, node.id]);
  state.anchor = node.id;
  if (duplicate) {
    render();
    notify('Those markers are already connected.');
  } else {
    changed();
  }
}

function askDialog(dialog) {
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
}

async function calibrate(point) {
  if (!state.scalePoint) {
    state.scalePoint = point;
    render();
    return;
  }
  const distance = planner.length(state.scalePoint, point);
  if (distance < 1) {
    notify('Choose two distinct points on the plan.', true);
    return;
  }
  const field = byId('scale-meters');
  field.value = '';
  const outcome = await askDialog(byId('scale-dialog'));
  if (outcome === 'apply') {
    state.project.metersPerUnit = field.valueAsNumber / distance;
    state.dirty = true;
  }
  setTool('select');
}

stage.addEventListener('click', async event => {
  notify();
  const target = event.target.closest('.marker');
  const node = target && getNode(target.dataset.id);
  const point = node || pointAtEvent(event);
  switch (state.tool) {
    case 'select':
      selectNode(node?.id ?? null);
      break;
    case 'door':
    case 'window':
    case 'exit':
    case 'junction':
      if (node) return selectNode(node.id);
      state.selected = addNode(state.tool, point).id;
      changed();
      break;
    case 'link':
      if (node) connect(node);
      else notify('Select an existing map marker to trace a connection.');
      break;
    case 'start':
      if (node && !planner.canStart(node)) {
        notify('Choose a walkable point or a verified door as the start.', true);
        return;
      }
      state.project.startId = (node || addNode('junction', point, 'Start point')).id;
      state.selected = state.project.startId;
      state.dirty = true;
      setTool('select');
      break;
    case 'scale':
      await calibrate(point);
      break;
    case 'move':
      if (node) {
        notify('Click an empty location to move this marker.');
        return;
      }
      const moved = getNode(state.selected);
      Object.assign(moved, point);
      delete moved.bounds;
      if (moved.kind !== 'junction') moved.verified = false;
      moved.blocked = false;
      state.project.links = state.project.links.filter(link => !link.includes(moved.id));
      state.dirty = true;
      setTool('select');
      notify('Marker moved. Trace its connections again and review it if required.');
      break;
  }
});

function zoomTo(zoom) {
  const oldWidth = stage.offsetWidth;
  const oldHeight = stage.offsetHeight;
  const x = Math.max(.5 * scroller.clientWidth, scroller.scrollLeft + scroller.clientWidth / 2) / oldWidth;
  const y = Math.min(.5, scroller.clientHeight / (2 * oldHeight)) + scroller.scrollTop / oldHeight;
  state.zoom = Math.max(1, Math.min(4, zoom));
  updateMapSize();
  scroller.scrollLeft = x * stage.offsetWidth - scroller.clientWidth / 2;
  scroller.scrollTop = y * stage.offsetHeight - scroller.clientHeight / 2;
  render();
}

function imageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The plan image could not be opened.'));
    image.src = url;
  });
}

function scaledCanvas(width, height) {
  const scale = Math.min(1, 3000 / Math.max(width, height));
  const image = make('canvas');
  image.width = Math.max(1, Math.round(width * scale));
  image.height = Math.max(1, Math.round(height * scale));
  return image;
}

async function renderPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await imageFromUrl(url);
    const raster = scaledCanvas(image.naturalWidth, image.naturalHeight);
    raster.getContext('2d').drawImage(image, 0, 0, raster.width, raster.height);
    return { raster, page: null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let pdfLibrary;
async function renderPdf(file) {
  pdfLibrary ??= loadEmbeddedPdf();
  const { pdfjs, factories } = await pdfLibrary;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    useWorkerFetch: false,
    useSystemFonts: true,
    ...factories,
  });
  try {
    const pdf = await task.promise;
    let pageNumber = 1;
    if (pdf.numPages > 1) {
      const numberInput = byId('page-number');
      numberInput.max = String(pdf.numPages);
      numberInput.value = '1';
      byId('page-description').textContent = `This PDF contains ${pdf.numPages} pages. Select the page with the floor you want to map.`;
      if (await askDialog(byId('page-dialog')) !== 'apply') return null;
      pageNumber = numberInput.valueAsNumber;
    }
    const page = await pdf.getPage(pageNumber);
    const original = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(5, 3000 / Math.max(original.width, original.height)) });
    const raster = scaledCanvas(viewport.width, viewport.height);
    await page.render({ canvas: raster, viewport, annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
    return { raster, page: pdf.numPages > 1 ? pageNumber : null };
  } finally {
    await task.destroy();
  }
}

function setBusy(busy) {
  state.busy = busy;
  for (const id of ['upload', 'load-project', 'load-sample', 'scan-mode']) byId(id).disabled = busy;
  renderDetection();
}

function useProject(project, image = null) {
  state.project = project;
  state.image = image;
  state.detection = { status: project.nodes.some(node => node.source === 'model') ? 'saved' : 'idle' };
  state.zoom = 1;
  state.selected = null;
  state.dirty = false;
  scroller.scrollTop = 0;
  scroller.scrollLeft = 0;
  updateMapSize();
  setTool('select');
}

async function replaceAllowed() {
  if (!state.dirty) return true;
  const decision = await askDialog(byId('replace-dialog'));
  if (decision === 'save') downloadProject();
  return decision === 'save' || decision === 'apply';
}

async function uploadPlan(file) {
  if (!file || state.busy) return;
  if (file.size > 30 * 1024 ** 2) return notify('Choose a plan file up to 30 MB.', true);
  const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
  if (!isPdf && !/\.(png|jpe?g|webp)$/i.test(file.name)) return notify('Choose a PDF, PNG, JPEG, or WebP plan.', true);
  if (!await replaceAllowed()) return;
  setBusy(true);
  notify('Opening floor plan…');
  try {
    const loaded = isPdf ? await renderPdf(file) : await renderPhoto(file);
    if (!loaded) return notify();
    const { raster, page } = loaded;
    const background = { type: 'image', width: raster.width, height: raster.height, data: raster.toDataURL('image/png') };
    if (background.data === 'data:,') throw new Error('The floor plan was too large to display.');
    const name = file.name.replace(/\.[^.]+$/, '');
    const project = {
      version: 1, title: name || 'Imported floor', source: page ? `${file.name} · page ${page}` : file.name,
      background, nodes: [], links: [], metersPerUnit: null, startId: null,
    };
    useProject(project, raster);
    detectOpenings();
  } catch (error) {
    const message = error.name === 'PasswordException' ? 'Choose a PDF without password protection.' :
      isPdf ? 'This PDF could not be opened. Try another PDF or export the floor as a PNG.' : error.message;
    notify(message, true);
  } finally {
    setBusy(false);
  }
}

function downloadProject() {
  const blob = new Blob([JSON.stringify(state.project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = make('a');
  link.href = url;
  const name = state.project.title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80);
  link.download = `${name || 'floor'}-project.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  state.dirty = false;
}

async function loadProject(file) {
  if (!file || state.busy) return;
  if (file.size > 56 * 1024 ** 2) return notify('This project file is too large to open.', true);
  if (!await replaceAllowed()) return;
  setBusy(true);
  try {
    const project = planner.validate(JSON.parse(await file.text()));
    const { background } = project;
    const image = background.type === 'image' ? await imageFromUrl(background.data) : null;
    if (image && (image.naturalWidth !== background.width || image.naturalHeight !== background.height)) {
      throw new Error('The saved image dimensions do not match the project.');
    }
    useProject(project, image);
    notify('Project opened.');
  } catch {
    notify('This is not a valid planner project.', true);
  } finally {
    setBusy(false);
  }
}

function preparePrint() {
  if (state.printReady) return;
  const { project } = state;
  const { width, height } = project.background;
  const result = route();
  const scale = 2200 / Math.max(width, height);
  const printCanvas = make('canvas');
  printCanvas.width = Math.max(1, Math.round(width * scale));
  printCanvas.height = Math.max(1, Math.round(height * scale));
  drawPlan(printCanvas, project, state.image, result, { print: true, unit: Math.max(width, height) / 950 });
  byId('print-image').src = printCanvas.toDataURL('image/png');
  byId('print-title').textContent = project.title;
  byId('print-source').textContent = project.source;
  const start = getNode(project.startId);
  byId('print-route').textContent = result ? `${start.label} → ${result.exit.label} · ${distanceLabel(result)}` :
    start ? `No verified route available from ${start.label}` : 'Start point has not been set';
  const blocked = project.nodes.filter(node => node.blocked);
  const waiting = project.nodes.filter(pending);
  const scenario = blocked.length ? `Blocked in this drill: ${blocked.map(node => node.label).join(', ')}` : 'No exits blocked in this drill';
  byId('print-blocked').textContent = `${scenario} · ${waiting.length} marker${waiting.length === 1 ? '' : 's'} pending review`;
  state.printReady = true;
}

async function printMap() {
  preparePrint();
  await byId('print-image').decode().catch(() => {});
  window.print();
}

function selectFile(input, handler) {
  byId(input).addEventListener('change', event => {
    const [file] = event.currentTarget.files;
    event.currentTarget.value = '';
    handler(file);
  });
}

for (const tool of document.querySelectorAll('.toolbar button')) {
  tool.addEventListener('click', () => setTool(tool.dataset.tool));
}
byId('upload').addEventListener('click', () => byId('plan-file').click());
byId('load-project').addEventListener('click', () => byId('project-file').click());
byId('save-project').addEventListener('click', downloadProject);
byId('detect').addEventListener('click', detectOpenings);
byId('load-sample').addEventListener('click', async () => {
  if (await replaceAllowed()) useProject(planner.example());
});
selectFile('plan-file', uploadPlan);
selectFile('project-file', loadProject);
byId('restore').addEventListener('click', () => {
  for (const node of state.project.nodes) node.blocked = false;
  changed();
});
byId('zoom-out').addEventListener('click', () => zoomTo(state.zoom / 1.35));
byId('zoom-in').addEventListener('click', () => zoomTo(state.zoom * 1.35));
byId('zoom-fit').addEventListener('click', () => zoomTo(1));
byId('print').addEventListener('click', printMap);
addEventListener('beforeprint', preparePrint);
addEventListener('keydown', event => {
  if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setTool('select');
  if (event.key.toLowerCase() === 'p' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    printMap();
  }
});
new ResizeObserver(() => {
  updateMapSize();
  updateCanvas();
}).observe(document.querySelector('.board'));
addEventListener('resize', () => {
  updateMapSize();
  updateCanvas();
});
updateMapSize();
render();
