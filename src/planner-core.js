const planner = (() => {
  const kinds = new Set(['junction', 'door', 'window', 'exit']);
  const length = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const edgeKey = (a, b) => [a, b].sort().join(':');
  const canRoute = node => node.kind === 'junction' ||
    ((node.kind === 'door' || node.kind === 'exit') && node.verified && !node.blocked);
  const canStart = node => node.kind !== 'exit' && canRoute(node);

  function route(project, startId) {
    const walkable = project.nodes.filter(canRoute);
    const points = new Map(walkable.map(node => [node.id, node]));
    if (!points.has(startId) || !canStart(points.get(startId))) return null;

    const neighbors = new Map(walkable.map(node => [node.id, []]));
    for (const [a, b] of project.links) {
      if (!points.has(a) || !points.has(b)) continue;
      const distance = length(points.get(a), points.get(b));
      neighbors.get(a).push([b, distance]);
      neighbors.get(b).push([a, distance]);
    }

    const distances = new Map([[startId, 0]]);
    const previous = new Map();
    const visited = new Set();
    const queue = [[startId, 0]];
    function push(entry) {
      let i = queue.length;
      while (i > 0) {
        const parent = Math.floor((i - 1) / 2);
        if (queue[parent][1] <= entry[1]) break;
        queue[i] = queue[parent];
        i = parent;
      }
      queue[i] = entry;
    }

    function pop() {
      const first = queue[0];
      const last = queue.pop();
      if (!queue.length) return first;
      let i = 0;
      while (2 * i + 1 < queue.length) {
        let child = 2 * i + 1;
        if (child + 1 < queue.length && queue[child + 1][1] < queue[child][1]) child++;
        if (queue[child][1] >= last[1]) break;
        queue[i] = queue[child];
        i = child;
      }
      queue[i] = last;
      return first;
    }

    while (queue.length) {
      const [id, distance] = pop();
      if (visited.has(id)) continue;
      visited.add(id);
      if (points.get(id).kind === 'exit') {
        const path = [id];
        while (path.at(-1) !== startId) path.push(previous.get(path.at(-1)));
        return { exit: points.get(id), distance, points: path.reverse().map(key => points.get(key)) };
      }
      for (const [next, step] of neighbors.get(id)) {
        const candidate = distance + step;
        if (candidate >= (distances.get(next) ?? Infinity)) continue;
        distances.set(next, candidate);
        previous.set(next, id);
        push([next, candidate]);
      }
    }
    return null;
  }

  function example() {
    const nodes = [
      ['west', 'exit', 'West exit', 76, 320],
      ['east', 'exit', 'East exit', 974, 320],
      ['west-aisle', 'junction', 'West concourse', 170, 320],
      ['central-aisle', 'junction', 'Central concourse', 470, 320],
      ['east-aisle', 'junction', 'East concourse', 747, 320],
      ['atrium', 'junction', 'Atrium junction', 884, 320],
      ['food', 'door', 'Food hall door', 470, 402],
      ['market', 'door', 'Market door', 170, 234],
      ['arcade', 'door', 'Arcade door', 470, 234],
      ['cinema', 'door', 'Cinema door', 747, 234],
      ['shops', 'door', 'Retail door', 884, 234],
      ['origin', 'junction', 'Food hall', 470, 480],
    ].map(([id, kind, label, x, y]) => ({ id, kind, label, x, y, verified: id !== 'shops', blocked: false }));

    return {
      version: 1,
      title: 'Mall · Ground floor',
      source: 'Fictional training layout',
      background: { type: 'sample', width: 1050, height: 620 },
      nodes,
      links: [
        ['west', 'west-aisle'], ['west-aisle', 'central-aisle'],
        ['central-aisle', 'east-aisle'], ['east-aisle', 'atrium'], ['atrium', 'east'],
        ['food', 'central-aisle'], ['origin', 'food'], ['market', 'west-aisle'],
        ['arcade', 'central-aisle'], ['cinema', 'east-aisle'], ['shops', 'atrium'],
      ],
      metersPerUnit: 0.12,
      startId: 'origin',
    };
  }

  function validate(project) {
    const fail = () => { throw new Error('This is not a valid planner project.'); };
    if (!project || project.version !== 1 || typeof project.title !== 'string' ||
        typeof project.source !== 'string' || !Array.isArray(project.nodes) ||
        !Array.isArray(project.links) || project.nodes.length > 2000 || project.links.length > 12000) fail();
    const { background } = project;
    if (!background || !Number.isInteger(background.width) || !Number.isInteger(background.height) ||
        background.width < 1 || background.height < 1 || background.width > 3200 || background.height > 3200) fail();
    if (background.type === 'sample') {
      if (background.width !== 1050 || background.height !== 620) fail();
    } else if (background.type !== 'image' || typeof background.data !== 'string' ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(background.data)) fail();
    if (project.metersPerUnit !== null &&
        (!Number.isFinite(project.metersPerUnit) || project.metersPerUnit <= 0)) fail();

    const nodes = new Map();
    for (const node of project.nodes) {
      if (!node || typeof node.id !== 'string' || !/^[\w-]{1,70}$/.test(node.id) ||
          nodes.has(node.id) || !kinds.has(node.kind) || typeof node.label !== 'string' ||
          !Number.isFinite(node.x) || !Number.isFinite(node.y) || node.x < 0 || node.y < 0 ||
          node.x > background.width || node.y > background.height || typeof node.verified !== 'boolean' ||
          typeof node.blocked !== 'boolean' || (node.blocked && (node.kind !== 'exit' || !node.verified))) fail();
      if (node.source !== undefined && node.source !== 'model') fail();
      if (node.bounds !== undefined) {
        const bounds = node.bounds;
        if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) ||
            bounds[0] < 0 || bounds[1] < 0 || bounds[2] > background.width || bounds[3] > background.height ||
            bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) fail();
      }
      nodes.set(node.id, node);
    }
    const edges = new Set();
    for (const link of project.links) {
      if (!Array.isArray(link) || link.length !== 2 || !nodes.has(link[0]) || !nodes.has(link[1]) ||
          link[0] === link[1] || link.some(id => nodes.get(id).kind === 'window')) fail();
      const key = edgeKey(...link);
      if (edges.has(key)) fail();
      edges.add(key);
    }
    if (project.startId !== null && (!nodes.has(project.startId) || nodes.get(project.startId).kind === 'window')) fail();
    return project;
  }

  return { example, route, length, edgeKey, validate, canStart };
})();
