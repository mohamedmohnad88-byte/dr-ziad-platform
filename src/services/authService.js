import { InvalidCredentialsError, MissingLoginPhoneError } from '../core/errors.js';
import { normalizePhone, normalizeStudentCode } from '../core/validation.js';

export class AuthService {
  constructor(repository) {
    this.repository = repository;
  }

  // The password is the guardian's phone number, or the student's own number when
  // there is no guardian number on file.
  login(studentCode, password) {
    const code = normalizeStudentCode(studentCode);
    const student = this.repository.findStudentByCode(code);

    if (!student) {
      throw new InvalidCredentialsError();
    }

    const expectedPhone = this.repository.getStudentLoginPhone(student);

    if (!expectedPhone) {
      throw new MissingLoginPhoneError();
    }

    if (normalizePhone(expectedPhone) !== normalizePhone(password)) {
      throw new InvalidCredentialsError();
    }

    if (student.status !== 'active') {
      throw new InvalidCredentialsError('الحساب غير نشط. يرجى مراجعة الإدارة.');
    }

    // In demo mode, we return a simple session object.
    return {
      studentId: student.id,
      name: student.name,
      code: student.code,
      loginAt: new Date().toISOString(),
    };
  }

  // Looks a student up by the guardian's (or the student's) phone number so the
  // login card can hand the student code back.
  recoverByPhone(phone) {
    const normalized = normalizePhone(phone);
    if (normalized.length < 8) return [];

    return this.repository.findStudentsByPhone(normalized).map((student) => ({
      id: student.id,
      name: student.name,
      code: student.code,
      status: student.status,
    }));
  }

  verifySession(session) {
    if (!session || !session.studentId) return null;
    const student = this.repository.getStudent(session.studentId);
    if (!student || student.status !== 'active') return null;
    return student;
  }
}
