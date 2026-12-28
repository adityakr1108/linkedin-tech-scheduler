export const templates={
  lesson:['Technical lesson','auto',['What I learned','The problem','What I tried and why','What I would do differently']],
  launch:['Project launch','cover',['What I built','Who it helps','One implementation detail','Link or next step']],
  progress:['Progress update','none',['What changed','Why it matters','What I am working on next']]
};

export const validTemplate=key=>typeof key==='string'&&Object.hasOwn(templates,key);
export const templateText=key=>validTemplate(key)?templates[key][2].map(section=>'['+section+']').join('\n\n'):'';
export const findTemplate=text=>Object.keys(templates).find(key=>templateText(key)===text.trim())||'';
