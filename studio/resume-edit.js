export function findResumePassage(text,quote){
  if(!quote)return null;
  const start=text.indexOf(quote);
  if(start<0||text.indexOf(quote,start+1)>=0)return null;
  return {start,end:start+quote.length};
}
