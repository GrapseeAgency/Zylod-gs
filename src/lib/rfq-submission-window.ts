/** Deadline limits new or revised supplier submissions, not award/conversion
 * of an already recorded quote. Never rewrite the stored RFQ status on read. */
export function rfqSubmissionWindow(status:string,deadline:Date|null,now:Date=new Date()){
  if(status!=='open'&&status!=='quoted')return 'request_finished' as const
  if(deadline&&deadline.getTime()<now.getTime())return 'deadline_passed' as const
  return 'open' as const
}
