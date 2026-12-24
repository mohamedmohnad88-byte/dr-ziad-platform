import { getAccessStatus, hasPresentAttendance } from '../core/domain.js';

export class AttendanceService {
  constructor(repository) {
    this.repository = repository;
  }

  markAttendance(studentId, lessonId, status) {
    const record = this.repository.upsertAttendance(studentId, lessonId, status);

    // If attendance changes to present, the student gains free access to that specific lesson.
    // If attendance changes from present to absent, previously purchased access remains valid.
    this.recordAccessChange(studentId, lessonId, status);

    return record;
  }

  getStudentAttendanceHistory(studentId) {
    const records = this.repository.getAttendanceForStudent(studentId);
    return records.map((record) => {
      const lesson = this.repository.getLesson(record.lessonId);
      return {
        ...record,
        lessonTitle: lesson?.title || 'درس محذوف',
        lessonId: record.lessonId,
      };
    });
  }

  getLessonAttendance(lessonId) {
    const students = this.repository.listStudents();
    const records = this.repository.getAttendanceForLesson(lessonId);

    return students.map((student) => {
      const record = records.find((r) => String(r.studentId) === String(student.id));
      return {
        student,
        status: record?.status || null,
        recordId: record?.id || null,
        updatedAt: record?.updatedAt || null,
      };
    });
  }

  getAttendanceSummaryForStudent(studentId) {
    const history = this.getStudentAttendanceHistory(studentId);
    const present = history.filter((h) => h.status === 'present').length;
    const absent = history.filter((h) => h.status === 'absent').length;
    const total = history.length;

    return {
      total,
      present,
      absent,
      presentRate: total ? Math.round((present / total) * 100) : 0,
    };
  }

  // Private helper: no-op placeholder for future audit logging.
  recordAccessChange(studentId, lessonId, status) {
    void studentId;
    void lessonId;
    void status;
  }
}
