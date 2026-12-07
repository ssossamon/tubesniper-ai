/* TubeSniper AI prompts. Every prompt asks for JSON and forbids inventing anything not in the transcripts. */
var TSPrompts = (function () {
  'use strict';
  function mmss(s) { s = Math.max(0, Math.floor(s)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }
  // transcript segments -> compact "[m:ss] text" lines, about one line per 30 seconds, capped in length
  function compact(segs, maxChars) {
    var out = [], cur = null;
    segs.forEach(function (g) {
      if (!cur || g.s - cur.s >= 30) { if (cur) out.push(cur); cur = { s: g.s, t: g.text }; } else cur.t += ' ' + g.text;
    });
    if (cur) out.push(cur);
    var text = out.map(function (o) { return '[' + mmss(o.s) + '] ' + o.t.replace(/\s+/g, ' ').trim(); }).join('\n');
    return text.length > (maxChars || 60000) ? text.slice(0, maxChars || 60000) + '\n[transcript cut for length]' : text;
  }

  function extract(video, goal) {
    return {
      system: 'You read one YouTube transcript and list the concrete, actionable tips the creator gives. Rules: use only what is said in this transcript; never add your own advice. ' +
        'A tip is something a viewer can do or check (not a story, intro, sponsor read, or call to subscribe). Write each tip as one short instruction in plain words, then one sentence of detail from the video (numbers, tools, examples the creator gives). ' +
        'Give the start time in seconds where the creator says it. At most 12 tips; if the video has none, return an empty list. Reply with JSON only: {"tips":[{"tip":"","detail":"","sec":0}]}',
      user: 'Video: "' + video.title + '" by ' + video.channel + '\n' + (goal ? 'The reader wants: ' + goal + '. Prefer tips about that.\n' : '') + '\nTranscript:\n' + compact(video.segments)
    };
  }

  // tips from every video -> groups of the same advice
  function merge(tips, topic, goal) {
    return {
      system: 'You group tips from several YouTube videos on the same topic. Tips that give the same advice (even in different words) go in one group. Do not merge tips that only share a theme. ' +
        'For each group write the advice once as a short plain instruction, plus one sentence that combines the most useful specifics from its tips. Use only what the tips say. ' +
        'Every tip id must appear in exactly one group. Reply with JSON only: {"groups":[{"tip":"","detail":"","ids":["T1","T7"]}]}',
      user: 'Topic: ' + topic + (goal ? '\nThe reader wants: ' + goal : '') + '\n\nTips (id | video | tip — detail):\n' +
        tips.map(function (t) { return t.id + ' | ' + t.v + ' | ' + t.tip + ' — ' + t.detail; }).join('\n')
    };
  }

  function outline(dig) {
    return {
      system: 'You plan a YouTube video from research. Use only the tips given; do not invent facts or numbers. Reply with JSON only: ' +
        '{"titles":["",""," "],"hook":"","sections":[{"heading":"","points":[""]}],"close":""}',
      user: 'Topic: ' + dig.topic + '\nTips, most agreed first (agreement in brackets):\n' +
        dig.groups.slice(0, 15).map(function (g) { return '- ' + g.tip + ' [' + g.count + ' creators]: ' + g.detail; }).join('\n')
    };
  }
  return { extract: extract, merge: merge, outline: outline, compact: compact, mmss: mmss };
})();
