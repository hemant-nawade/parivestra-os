/** Today's date in India (yyyy-mm-dd). The browser clock may be UTC or another zone; the business runs on IST. */
export function todayIST(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
