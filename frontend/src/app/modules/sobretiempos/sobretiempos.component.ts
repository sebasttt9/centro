import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Agente, AsignacionCalendario, ShiftClass } from '../../core/models/models';
import { AgentesService } from '../../core/services/agentes.service';
import { AsignacionesCalendarioService } from '../../core/services/asignaciones-calendario.service';
import { AsignacionesService } from '../../core/services/asignaciones.service';
import { firstValueFrom } from 'rxjs';

@Component({
    selector: 'app-sobretiempos',
    standalone: true,
    imports: [CommonModule, FormsModule, RouterModule],
    templateUrl: './sobretiempos.component.html',
    styleUrls: ['./sobretiempos.component.css'],
})
export class SobretiemposComponent implements OnInit {
    agente: Agente | null = null;
    agenteId = 0;
    anio = new Date().getFullYear();
    mes = new Date().getMonth() + 1;
    dia = new Date().getDate();

    cargando = false;
    guardando = false;
    errorCarga = '';

    metodo: '100' | '50' = '100';
    inicioParcial = '19:00';
    finParcial = '23:00';

    tieneTurnoBase = false;
    claseActiva: ShiftClass | null = null;
    esDiaLaboralClase = false;

    constructor(
        private route: ActivatedRoute,
        private router: Router,
        private agentesService: AgentesService,
        private asignacionesService: AsignacionesService,
        private asignacionesCalendarioService: AsignacionesCalendarioService,
    ) { }

    ngOnInit(): void {
        this.route.queryParamMap.subscribe((params) => {
            this.agenteId = Number(params.get('agente_id') || 0);
            this.anio = Number(params.get('anio') || new Date().getFullYear());
            this.mes = Number(params.get('mes') || (new Date().getMonth() + 1));
            this.dia = Number(params.get('dia') || new Date().getDate());
            void this.cargarContexto();
        });
    }

    async cargarContexto(): Promise<void> {
        this.cargando = true;
        this.errorCarga = '';
        try {
            const [agentes, asignacionesTurnosMes, reglasTurnos] = await Promise.all([
                firstValueFrom(this.agentesService.getAll()),
                firstValueFrom(this.asignacionesService.getAsignaciones(this.anio, this.mes, 'turnos')),
                firstValueFrom(this.asignacionesCalendarioService.getActivas('turnos')),
            ]);

            this.agente = agentes.find((a) => a.id === this.agenteId) || null;
            this.tieneTurnoBase = asignacionesTurnosMes.some((a) =>
                a.agente_id === this.agenteId && a.dia === this.dia && !!a.turno_id,
            );

            const fechaIso = `${this.anio}-${String(this.mes).padStart(2, '0')}-${String(this.dia).padStart(2, '0')}`;
            const reglaActiva = reglasTurnos
                .filter((r) => r.agente_id === this.agenteId && r.fecha_inicio <= fechaIso && r.fecha_fin >= fechaIso)
                .sort((a, b) => b.fecha_inicio.localeCompare(a.fecha_inicio))[0] || null;

            this.claseActiva = (reglaActiva?.clase_turno as ShiftClass | undefined) || null;
            this.esDiaLaboralClase = this.claseActiva
                ? this.calcularEsDiaLaboralPorClase(new Date(this.anio, this.mes - 1, this.dia), this.claseActiva, reglaActiva?.fecha_inicio || fechaIso)
                : false;
        } catch {
            this.errorCarga = 'No se pudo cargar el contexto de sobretiempos.';
        } finally {
            this.cargando = false;
        }
    }

    private calcularEsDiaLaboralPorClase(fecha: Date, clase: ShiftClass, fechaInicioISO: string): boolean {
        if (clase === '5-2') {
            const day = fecha.getDay();
            return day >= 1 && day <= 5;
        }

        const [y, m, d] = fechaInicioISO.split('-').map(Number);
        const inicio = new Date(y, (m || 1) - 1, d || 1);
        const diffMs = fecha.getTime() - inicio.getTime();
        const diffDays = Math.floor(diffMs / 86400000);
        if (diffDays < 0) {
            return false;
        }
        const ciclo = diffDays % 6;
        return ciclo < 4;
    }

    get notificacionEstadoDia(): string {
        return this.tieneTurnoBase
            ? 'Este día tiene turno base registrado en Turnos.'
            : 'Este día no tiene turno base; aplica como día libre.';
    }

    get notificacionConflictoClase(): string {
        if (this.metodo !== '100') {
            return '';
        }
        if (!this.esDiaLaboralClase) {
            return '';
        }
        return 'Advertencia: este día aparece como laborable por clase 4-2/5-2; método 100% podría entrar en conflicto.';
    }

    get horarioFinal(): { inicio: string; fin: string } {
        if (this.metodo === '100') {
            return { inicio: '07:00', fin: '19:00' };
        }
        return { inicio: this.inicioParcial, fin: this.finParcial };
    }

    get horasNocturnas25(): string {
        const { inicio, fin } = this.horarioFinal;
        const toMin = (val: string) => {
            const [h, m] = val.split(':').map(Number);
            return (h || 0) * 60 + (m || 0);
        };

        const start = toMin(inicio);
        const end = toMin(fin);
        const overlap = (aStart: number, aEnd: number, bStart: number, bEnd: number) => {
            const expand = (s: number, e: number) => (e >= s ? [[s, e]] : [[s, 1440], [0, e]]);
            let total = 0;
            for (const [sa, ea] of expand(aStart, aEnd)) {
                for (const [sb, eb] of expand(bStart, bEnd)) {
                    const left = Math.max(sa, sb);
                    const right = Math.min(ea, eb);
                    if (right > left) {
                        total += right - left;
                    }
                }
            }
            return total;
        };

        const nocturnasMin = overlap(start, end, 19 * 60, 6 * 60);
        return (nocturnasMin / 60).toFixed(2).replace(/\.00$/, '');
    }

    async guardar(): Promise<void> {
        if (!this.agenteId) {
            alert('Falta operador para registrar sobretiempo.');
            return;
        }

        const { inicio, fin } = this.horarioFinal;
        if (!inicio || !fin) {
            alert('Debe completar hora de inicio y fin.');
            return;
        }

        this.guardando = true;
        try {
            await firstValueFrom(
                this.asignacionesService.asignarSobretiempo(
                    this.agenteId,
                    this.anio,
                    this.mes,
                    this.dia,
                    inicio,
                    fin,
                ),
            );
            alert('Sobretiempo registrado correctamente.');
            this.volverAsignacion();
        } catch {
            alert('No se pudo registrar el sobretiempo.');
        } finally {
            this.guardando = false;
        }
    }

    volverAsignacion(): void {
        this.router.navigate(['/asignacion/sobretiempos'], {
            queryParams: {
                anio: this.anio,
                mes: this.mes,
            },
        });
    }
}
