// One place for "the database refused this write", in words a person can act on.
// Used by both the admin panel and the student portal so a refused write is never
// silent and never reads as success.
export function describeWriteError(error) {
  const code = String(error?.code || error?.message || '');
  if (code.includes('permission-denied')) return 'مفيش صلاحية للحفظ من الحساب ده';
  if (code.includes('unauthenticated')) return 'الجلسة انتهت، سجّل دخول تاني';
  if (code.includes('resource-exhausted')) return 'حد الاستخدام اليومي للقاعدة خلص';
  if (code.includes('unavailable') || code.includes('offline') || code.includes('network'))
    return 'مفيش اتصال بقاعدة البيانات';
  if (code.includes('failed-precondition')) return 'العملية مش متسقة، جرّب تاني';
  return 'الخادم رفض الحفظ';
}
