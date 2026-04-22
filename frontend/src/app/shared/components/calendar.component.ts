import { Component, Input, Output, EventEmitter } from '@angular/core';

@Component({
    selector: 'app-calendar',
    templateUrl: './calendar.component.html',
    styleUrls: ['./calendar.component.css'],
    standalone: false
})
export class CalendarComponent {
  @Input() year: number = new Date().getFullYear();
  @Input() month?: number; // 1-12, si no se pasa, muestra el año completo
  @Input() data: any[] = [];
  @Output() dayClick = new EventEmitter<{ date: Date }>();

  get months(): number[] {
    return Array.from({ length: 12 }, (_, i) => i + 1);
  }

  getMonthName(month: number): string {
    return new Date(this.year, month - 1, 1).toLocaleString('es-ES', { month: 'long' });
  }

  getDaysInMonth(month: number): number {
    return new Date(this.year, month, 0).getDate();
  }

  getDayOfWeek(year: number, month: number, day: number): number {
    return new Date(year, month - 1, day).getDay();
  }


  onDayClick(date: Date) {
    this.dayClick.emit({ date });
  }

  getDate(year: number, month: number, day: number): Date {
    return new Date(year, month - 1, day);
  }

  getCellDay(month: number, week: number, dayOfWeek: number): number {
    // Primer día del mes (0=Domingo)
    const firstDay = this.getDayOfWeek(this.year, month, 1);
    // Día del mes para la celda
    const cellDay = week * 7 + dayOfWeek - firstDay + 1;
    return cellDay;
  }
}
