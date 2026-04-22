import { Component, OnInit } from '@angular/core';
import { HorasService } from '../../core/services/horas.service';
import { AgentesService } from '../../core/services/agentes.service';
import { HorasMensuales, Agente, Turno } from '../../core/models/models';
import { TurnosService } from '../../core/services/turnos.service';
import { OperatorOrderService } from '../../core/services/operator-order.service';
import { contrastTextColor } from '../../shared/color-utils';
import { normalizeTurnoCode } from '../../shared/utils/turno-code-parser';

@Component({
    selector: 'app-horas',
    templateUrl: './horas.component.html',
    styleUrls: ['./horas.component.css'],
    standalone: false
})
export class HorasComponent implements OnInit {
    currentYear: number = new Date().getFullYear();
    filtroMes: number = new Date().getMonth() + 1;
    turnos: Turno[] = [];
    agentes: Agente[] = [];
    agenteSeleccionado: Agente | null = null;
    horasAgente: HorasMensuales[] = [];

    constructor(
        private agentesService: AgentesService,
        private horasService: HorasService,
        private turnosService: TurnosService,
        private operatorOrderService: OperatorOrderService
    ) { }

    ngOnInit(): void {
        this.cargarAgentes();
        this.turnosService.getAll().subscribe(turnos => {
            this.turnos = turnos;
        });
    }

    cargarAgentes() {
        this.agentesService.getAll().subscribe(ags => this.agentes = this.operatorOrderService.sortAgentes(ags));
    }

    seleccionarOperador(agente: Agente) {
        this.agenteSeleccionado = agente;
        this.cargarHorasAgente(agente.id);
    }

    cargarHorasAgente(agenteId: number) {
        const anio = this.currentYear;
        const requests = [];
        for (let mes = 1; mes <= 12; mes++) {
            requests.push(this.horasService.getHorasMensuales(anio, mes));
        }
        Promise.all(requests.map(r => r.toPromise())).then(results => {
            this.horasAgente = ([] as any[]).concat(...results).filter(h => h.agente_id === agenteId);
        });
    }

    limpiarSeleccionOperador() {
        this.agenteSeleccionado = null;
        this.horasAgente = [];
    }

    getHorasDelMesSeleccionado(): HorasMensuales[] {
        if (!this.agenteSeleccionado) {
            return [];
        }
        return this.horasAgente
            .filter((h) => h.mes === this.filtroMes)
            .sort((a, b) => a.dia - b.dia);
    }

    getTurnoDisplay(turnoId: number): string {
        const turno = this.turnos.find((t) => t.id === turnoId);
        if (!turno) {
            return `Turno #${turnoId}`;
        }
        const codigo = normalizeTurnoCode(turno.codigo) || String(turno.codigo || '').trim().toUpperCase() || `#${turnoId}`;
        return `${codigo} · ${turno.nombre || `${turno.hora_inicio}-${turno.hora_fin}`}`;
    }

    getTurnoColor(turnoId: number): string {
        return this.turnos.find((t) => t.id === turnoId)?.color || '#64748b';
    }

    getContrastText(bgHex: string): string {
        return contrastTextColor(bgHex);
    }

    onPeriodoChange(): void {
        if (this.agenteSeleccionado) {
            this.cargarHorasAgente(this.agenteSeleccionado.id);
        }
    }
}
