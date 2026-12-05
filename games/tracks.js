/* Circuits for the racing games. Each is a closed loop through its control
 * points on a 1000 x 640 field; `width` is the tarmac width and `laps` the
 * race distance. A circuit may cross itself (see `eight`) — progress is only
 * ever counted a short way ahead of where a car already is. */
'use strict';

const LAYOUTS = {
  lakeside: {
    name: 'Lakeside', width: 84, laps: 4,
    points: [[150, 120], [420, 80], [700, 110], [880, 200], [860, 380], [700, 430],
      [560, 340], [430, 380], [450, 520], [300, 570], [130, 480], [100, 280]]
  },
  oval: {
    name: 'Speedway', width: 104, laps: 6,
    points: [[230, 130], [500, 105], [770, 130], [900, 320], [770, 510], [500, 535], [230, 510], [100, 320]]
  },
  eight: {
    name: 'Figure Eight', width: 80, laps: 4,
    points: [[110, 320], [170, 140], [340, 120], [500, 320], [660, 520], [830, 500],
      [890, 320], [830, 140], [660, 120], [500, 320], [340, 520], [170, 500]]
  },
  twister: {
    name: 'Twister', width: 72, laps: 3,
    points: [[110, 110], [300, 80], [400, 210], [520, 90], [740, 75], [900, 170], [890, 330],
      [740, 260], [640, 370], [800, 470], [760, 570], [560, 560], [450, 400], [330, 560],
      [130, 550], [80, 330]]
  }
};

/** Closed Catmull-Rom through the control points, twelve samples a segment. */
function sample(points) {
  const pts = [], n = points.length, per = 12;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i + n - 1) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      pts.push([0, 1].map((k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  return pts;
}

const TRACKS = {};
Object.keys(LAYOUTS).forEach((id) => {
  TRACKS[id] = Object.assign({ id, line: sample(LAYOUTS[id].points) }, LAYOUTS[id]);
});

const IDS = Object.keys(TRACKS);
const pick = (id) => TRACKS[id] || TRACKS[IDS[Math.floor(Math.random() * IDS.length)]];

module.exports = { TRACKS, IDS, pick };
