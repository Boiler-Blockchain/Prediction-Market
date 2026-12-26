// Identifies the local web server only. Exchange health is checked by the monitor.
export function GET(){
  return new Response('BoilerMarket shared host',{headers:{'Cache-Control':'no-store'}})
}
