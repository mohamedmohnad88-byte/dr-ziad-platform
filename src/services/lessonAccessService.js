import { getAccessStatus } from '../core/domain.js';

export class LessonAccessService {
  constructor(repository) {
    this.repository = repository;
  }

  getStudentAccessStatus(student, lesson) {
    if (!student || !lesson) return 'unavailable';

    const purchases = this.repository.getPurchasesForStudent(student.id);
    const attendance = this.repository.listAttendance().filter((a) => String(a.studentId) === String(student.id));

    return getAccessStatus({
      lesson,
      student,
      purchases,
      attendance,
    });
  }

  canAccess(student, lesson) {
    const status = this.getStudentAccessStatus(student, lesson);
    return ['free', 'available_via_attendance', 'purchased'].includes(status);
  }

  getAccessSummaryForStudent(student) {
    const lessons = this.repository.listLessons();
    const purchases = this.repository.getPurchasesForStudent(student.id);
    const attendance = this.repository.listAttendance().filter((a) => String(a.studentId) === String(student.id));

    return lessons.map((lesson) => {
      const status = getAccessStatus({
        lesson,
        student,
        purchases,
        attendance,
      });
      return {
        lesson,
        status,
        canAccess: ['free', 'available_via_attendance', 'purchased'].includes(status),
      };
    });
  }
}
