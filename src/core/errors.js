export class PlatformError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PlatformError';
    this.code = code;
  }
}

export class StudentNotFoundError extends PlatformError {
  constructor(message = 'طالب غير موجود') {
    super(message, 'STUDENT_NOT_FOUND');
  }
}

export class LessonNotFoundError extends PlatformError {
  constructor(message = 'درس غير موجود') {
    super(message, 'LESSON_NOT_FOUND');
  }
}

export class InsufficientBalanceError extends PlatformError {
  constructor(message = 'رصيد المحفظة غير كافٍ') {
    super(message, 'INSUFFICIENT_BALANCE');
  }
}

export class DuplicatePurchaseError extends PlatformError {
  constructor(message = 'تمت ملكية هذا الدرس مسبقاً') {
    super(message, 'DUPLICATE_PURCHASE');
  }
}

export class CodeAlreadyRedeemedError extends PlatformError {
  constructor(message = 'تم استخدام هذا الكود مسبقاً') {
    super(message, 'CODE_ALREADY_REDEEMED');
  }
}

export class CodeNotFoundError extends PlatformError {
  constructor(message = 'الكود غير صالح أو غير موجود') {
    super(message, 'CODE_NOT_FOUND');
  }
}

export class CodeExpiredError extends PlatformError {
  constructor(message = 'انتهت صلاحية الكود') {
    super(message, 'CODE_EXPIRED');
  }
}

export class InvalidCredentialsError extends PlatformError {
  constructor(message = 'بيانات الدخول غير صحيحة') {
    super(message, 'INVALID_CREDENTIALS');
  }
}

export class LessonUnavailableError extends PlatformError {
  constructor(message = 'الدرس غير متاح حالياً') {
    super(message, 'LESSON_UNAVAILABLE');
  }
}

export class StudentCodeTakenError extends PlatformError {
  constructor(message = 'كود الطالب مستخدم بالفعل لطالب آخر') {
    super(message, 'STUDENT_CODE_TAKEN');
  }
}

export class StudentCodeRequiredError extends PlatformError {
  constructor(message = 'لازم تكتب كود للطالب') {
    super(message, 'STUDENT_CODE_REQUIRED');
  }
}

export class MissingLoginPhoneError extends PlatformError {
  constructor(message = 'الحساب ده مالوش رقم مسجل. كلم إدارة المنصة.') {
    super(message, 'MISSING_LOGIN_PHONE');
  }
}
