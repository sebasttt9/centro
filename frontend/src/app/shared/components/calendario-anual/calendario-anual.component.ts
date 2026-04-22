import { Component, Input } from '@angular/core';
import { HorasMensuales, Turno, Motivo } from '../../../core/models/models';
import { deduplicateInitials } from '../../utils/turno-code-parser';

@Component({
    selector: 'app-calendario-anual',
    templateUrl: './calendario-anual.component.html',
    styleUrls: ['./calendario-anual.component.css'],
    standalone: false
})
export class CalendarioAnualComponent {
    @Input() horas: HorasMensuales[] = [];
    @Input() turnos: Turno[] = [];
    @Input() motivos: Motivo[] = [];
    @Input() anio: number = new Date().getFullYear();

    meses = [
        'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
        'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'
    ];

    diasPorMes(mes: number): number {
        return new Date(this.anio, mes + 1, 0).getDate();
    }

    getColor(hora: HorasMensuales): string {
        // Solo usar el color definido en el turno
        const turno = this.turnos.find(t => t.id === hora.turno_id);
        return turno?.color || '#cccccc'; // gris claro si no hay color definido
    }

    getTooltip(hora: HorasMensuales): string {
        const motivo = this.motivos.find(m => m.id === hora.motivo_id);
        const turno = this.turnos.find(t => t.id === hora.turno_id);
        let txt = '';
        if (motivo && motivo.nombre?.toLowerCase().includes('vac')) txt = 'Vacaciones';
        else if (motivo && motivo.nombre?.toLowerCase().includes('cambio')) txt = 'Cambio de turno';
        else txt = turno?.nombre || 'Turno';
        return `${txt} (${hora.dia}/${hora.mes}) - ${this.getHorasRegistroHms(hora)}`;
    }

    private parseTurnoHoras(turno?: Turno): number {
        if (!turno) return 0;

        const valorHora = String(turno.hora ?? '').trim();
        if (valorHora) {
            const decimal = Number(valorHora.replace(',', '.'));
            if (!Number.isNaN(decimal) && Number.isFinite(decimal)) {
                return decimal;
            }

            const hhmm = valorHora.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
            if (hhmm) {
                const h = Number(hhmm[1] || 0);
                const m = Number(hhmm[2] || 0);
                const s = Number(hhmm[3] || 0);
                return h + (m / 60) + (s / 3600);
            }
        }

        if (turno.hora_inicio && turno.hora_fin) {
            const toMinutes = (value: string): number | null => {
                const parts = value.split(':').map(Number);
                if (!parts.length || Number.isNaN(parts[0])) return null;
                return (parts[0] || 0) * 60 + (parts[1] || 0);
            };
            const inicio = toMinutes(turno.hora_inicio);
            const fin = toMinutes(turno.hora_fin);
            if (inicio == null || fin == null) return 0;
            let diff = fin - inicio;
            if (diff < 0) diff += 24 * 60;
            return diff / 60;
        }

        return 0;
    }

    private formatHours(value: number): string {
        const totalSecondsRaw = Math.round((value || 0) * 3600);
        const sign = totalSecondsRaw < 0 ? '-' : '';
        const totalSeconds = Math.abs(totalSecondsRaw);
        const hh = Math.floor(totalSeconds / 3600);
        const mm = Math.floor((totalSeconds % 3600) / 60);
        const ss = totalSeconds % 60;
        return `${sign}${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`;
    }

    getHorasRegistroHms(hora: HorasMensuales): string {
        const horasGuardadas =
            Number(hora.horas_extras || 0) +
            Number(hora.horas_suplementarias || 0) +
            Number(hora.horas_100 || 0) +
            Number(hora.horas_50 || 0) +
            Number(hora.horas_nocturnas || 0) +
            Number(hora.horas_25 || 0);

        if (horasGuardadas > 0) {
            return this.formatHours(horasGuardadas);
        }

        const turno = this.turnos.find(t => t.id === hora.turno_id);
        const horasTurno = this.parseTurnoHoras(turno);
        return this.formatHours(horasTurno);
    }

    getHorasPorDia(mes: number, dia: number): HorasMensuales | undefined {
        // Forzar que el campo mes sea 1-based (enero=1)
        return this.horas.find(h => Number(h.mes) === (mes + 1) && Number(h.dia) === Number(dia));
    }
    getTurnoSigla(hora: HorasMensuales): string {
        const turno = this.turnos.find(t => t.id === hora.turno_id);
        if (turno && turno.codigo) {
            return deduplicateInitials(turno.codigo) || turno.codigo.toUpperCase();
        }
        if (turno && turno.nombre) {
            const inicialesNombre = turno.nombre
                .split(/\s+/)
                .filter(Boolean)
                .map((part) => part.charAt(0))
                .join('');
            return deduplicateInitials(inicialesNombre);
        }
        return '';
    }
}
