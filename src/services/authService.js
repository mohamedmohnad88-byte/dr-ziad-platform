import { InvalidCredentialsError, StudentNotFoundError } from '../core/errors.js';

export class AuthService {
  constructor(repository) {
    this.repository = repository;
  }

  login(studentCode, pin) {
    const code = String(studentCode || '').trim().toUpperCase();
    const student = this.repository.findStudentByCode(code);

    if (!student) {
      throw new InvalidCredentialsError();
    }

    if (String(student.pin) !== String(pin).trim()) {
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

  verifySession(session) {
    if (!session || !session.studentId) return null;
    const student = this.repository.getStudent(session.studentId);
    if (!student || student.status !== 'active') return null;
    return student;
  }
}
