export class DemoDataAdapter {
  constructor() {
    this.key = 'dr-ziad-admin-data';
    this.storage = window.localStorage;
    this.load();
  }

  load() {
    try {
      const saved = this.storage.getItem(this.key);
      if (saved) {
        this.data = JSON.parse(saved);
      } else {
        this.data = {
          students: [],
          nextId: 1,
          stats: { total: 0, active: 0, recent: 0 },
          activities: []
        };
        this.save();
      }
    } catch (e) {
      // Fallback to empty state
      this.data = {
        students: [],
        nextId: 1,
        stats: { total: 0, active: 0, recent: 0 },
        activities: []
      };
      this.save();
    }
  }

  save() {
    try {
      this.storage.setItem(this.key, JSON.stringify(this.data));
    } catch (e) {
      // Storage full or unavailable — continue with in-memory
    }
  }

  getStudents() {
    return this.data.students;
  }

  getStudent(id) {
    return this.data.students.find(s => s.id === id);
  }

  addStudent(student) {
    const newStudent = {
      id: ++this.data.nextId,
      name: student.name || 'طالب جديد',
      email: student.email || '',
      code: this.generateCode(),
      joined: new Date().toISOString().split('T')[0],
      status: 'inactive',
      lessons: 0
    };
    this.data.students.push(newStudent);
    this.updateStats();
    this.save();
    return newStudent;
  }

  updateStudent(id, updates) {
    const idx = this.data.students.findIndex(s => s.id === id);
    if (idx !== -1) {
      this.data.students[idx] = { ...this.data.students[idx], ...updates };
      if (updates.status === 'active') {
        this.data.stats.active = this.data.students.filter(s => s.status === 'active').length;
      }
      this.updateStats();
      this.save();
      return this.data.students[idx];
    }
    return null;
  }

  deleteStudent(id) {
    const idx = this.data.students.findIndex(s => s.id === id);
    if (idx !== -1) {
      const removed = this.data.students[idx];
      this.data.students.splice(idx, 1);
      this.updateStats();
      this.save();
      return removed;
    }
    return null;
  }

  generateCode() {
    const prefix = 'STD';
    const num = String(this.data.nextId - 1).padStart(6, '0');
    return prefix + num;
  }

  addActivity(activity) {
    this.data.activities.push({
      id: Date.now(),
      type: activity.type,
      title: activity.title,
      time: new Date().toLocaleTimeString('ar-EG', { hour: 'numeric', minute: 'numeric' }),
      date: new Date().toLocaleDateString('ar-EG')
    });
    // Keep only last 5 activities
    if (this.data.activities.length > 5) {
      this.data.activities.pop();
    }
    this.save();
  }

  updateStats() {
    this.data.stats.total = this.data.students.length;
    this.data.stats.active = this.data.students.filter(s => s.status === 'active').length;
    // Recent activity count based on last 7 days
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    this.data.stats.recent = this.data.students.filter(s => new Date(s.joined) >= weekAgo).length;
  }

  getActivities() {
    return this.data.activities;
  }

  getStats() {
    return this.data.stats;
  }

  reset() {
    this.data = {
      students: [],
      nextId: 1,
      stats: { total: 0, active: 0, recent: 0 },
      activities: []
    };
    this.save();
  }
}