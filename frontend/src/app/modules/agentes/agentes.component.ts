import { Component, OnInit } from '@angular/core';
import { AgentesService } from '../../core/services/agentes.service';
import { Agente, CalendarModule } from '../../core/models/models';
import { DEFAULT_CALENDAR_MODULE } from '../../core/models/calendar-modules';
import { OperatorOrderService } from '../../core/services/operator-order.service';

@Component({
    selector: 'app-agentes',
    templateUrl: './agentes.component.html',
    styleUrls: ['./agentes.component.css'],
    standalone: false
})
export class AgentesComponent implements OnInit {
    agentes: Agente[] = [];
    operadoresDisponibles: Agente[] = [];
    nuevoAgente: any = { activo: true, supervisor: false };
    creando = false;
    confirmandoEliminacion = false;
    agenteAEliminarId: number | null = null;
    operadorArrastradoId: number | null = null;
    ordenOperadoresIds: number[] = [];
    cargandoExcel = false;
    mensajeExcel = '';

    constructor(
        private agentesService: AgentesService,
        private operatorOrderService: OperatorOrderService,
    ) { }

    ngOnInit(): void {
        this.cargarOrdenPersistido();
        this.cargarAgentes();
    }

    cargarAgentes() {
        this.agentesService.getAll().subscribe(data => {
            this.agentes = data;
            this.operadoresDisponibles = this.agentes.filter(
                (agente) => (agente.calendarios_habilitados || []).includes(DEFAULT_CALENDAR_MODULE)
            );
            this.aplicarOrdenVisual();
        });
    }

    toggleActivo(agente: Agente): void {
        if (!agente.legajo) {
            alert('No se puede cambiar estado: el operador no tiene identificador.');
            return;
        }
        const payload = {
            nombre: agente.nombre,
            apellido: agente.apellido || '',
            legajo: agente.legajo,
            activo: !agente.activo,
            calendarios_habilitados: agente.calendarios_habilitados || [DEFAULT_CALENDAR_MODULE],
        };
        this.agentesService.update(agente.id, payload).subscribe(() => {
            this.cargarAgentes();
        });
    }

    private cargarOrdenPersistido() {
        this.ordenOperadoresIds = this.operatorOrderService.getOrderIds();
    }

    private guardarOrdenPersistido() {
        this.operatorOrderService.setOrderIds(this.ordenOperadoresIds);
    }

    private getIndiceOrden(id: number): number {
        const idx = this.ordenOperadoresIds.indexOf(id);
        return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
    }

    private compararAgentesPorOrden(a: Agente, b: Agente): number {
        const ia = this.getIndiceOrden(a.id);
        const ib = this.getIndiceOrden(b.id);
        if (ia !== ib) {
            return ia - ib;
        }
        const na = `${a.nombre} ${a.apellido || ''}`.trim().toLowerCase();
        const nb = `${b.nombre} ${b.apellido || ''}`.trim().toLowerCase();
        return na.localeCompare(nb);
    }

    private aplicarOrdenVisual() {
        this.operadoresDisponibles = [...this.operadoresDisponibles].sort((a, b) => this.compararAgentesPorOrden(a, b));
    }

    mostrarFormulario() {
        this.creando = true;
        this.nuevoAgente = { activo: true, supervisor: false };
    }

    cancelar() {
        this.creando = false;
    }

    crearAgente() {
        if (!this.nuevoAgente.nombre || !this.nuevoAgente.apellido || !this.nuevoAgente.identificador) return;
        const calendarios: CalendarModule[] = this.nuevoAgente.supervisor
            ? [DEFAULT_CALENDAR_MODULE, 'supervisores']
            : [DEFAULT_CALENDAR_MODULE];
        const agentePayload = {
            nombre: this.nuevoAgente.nombre,
            apellido: this.nuevoAgente.apellido,
            legajo: this.nuevoAgente.identificador,
            activo: this.nuevoAgente.activo ?? true,
            calendarios_habilitados: calendarios,
        };
        this.agentesService.create(agentePayload).subscribe(() => {
            this.cargarAgentes();
            this.creando = false;
        });
    }

    toggleSupervisor(agente: Agente, checked: boolean): void {
        if (!agente.legajo) {
            return;
        }
        const habilitados = [...(agente.calendarios_habilitados || [DEFAULT_CALENDAR_MODULE])];
        const key = 'supervisores';
        if (checked && !habilitados.includes(key)) {
            habilitados.push(key);
        }
        if (!checked) {
            const idx = habilitados.indexOf(key);
            if (idx >= 0) habilitados.splice(idx, 1);
        }
        if (!habilitados.includes(DEFAULT_CALENDAR_MODULE)) {
            habilitados.push(DEFAULT_CALENDAR_MODULE);
        }
        const payload = {
            nombre: agente.nombre,
            apellido: agente.apellido || '',
            legajo: agente.legajo,
            activo: agente.activo,
            calendarios_habilitados: habilitados,
        };
        this.agentesService.update(agente.id, payload).subscribe(() => this.cargarAgentes());
    }

    generarIdentificador() {
        this.nuevoAgente.identificador = Math.random().toString(36).substring(2, 10).toUpperCase();
    }

    solicitarEliminarAgente(id: number) {
        this.agenteAEliminarId = id;
        this.confirmandoEliminacion = true;
    }

    cancelarEliminarAgente() {
        this.confirmandoEliminacion = false;
        this.agenteAEliminarId = null;
    }

    descargarPlantillaExcel(): void {
        this.cargandoExcel = true;
        this.mensajeExcel = '';
        this.agentesService.downloadExcelTemplate().subscribe({
            next: (blob) => {
                const url = window.URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = 'plantilla_operadores.xlsx';
                anchor.click();
                window.URL.revokeObjectURL(url);
                this.mensajeExcel = 'Plantilla Excel descargada.';
                this.cargandoExcel = false;
            },
            error: () => {
                this.mensajeExcel = 'No se pudo descargar la plantilla Excel.';
                this.cargandoExcel = false;
            },
        });
    }

    onExcelFileSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) {
            return;
        }

        this.cargandoExcel = true;
        this.mensajeExcel = '';
        this.agentesService.importExcel(file).subscribe({
            next: (result) => {
                const creados = Number(result?.creados || 0);
                const actualizados = Number(result?.actualizados || 0);
                const errores = Array.isArray(result?.errores) ? result.errores.length : 0;
                this.mensajeExcel = `Importación completa: ${creados} creados, ${actualizados} actualizados${errores ? `, ${errores} observaciones` : ''}.`;
                this.cargandoExcel = false;
                input.value = '';
                this.cargarAgentes();
            },
            error: () => {
                this.mensajeExcel = 'No se pudo importar el archivo Excel.';
                this.cargandoExcel = false;
                input.value = '';
            },
        });
    }

    confirmarEliminarAgente() {
        if (!this.agenteAEliminarId) {
            this.cancelarEliminarAgente();
            return;
        }
        this.agentesService.delete(this.agenteAEliminarId).subscribe(() => {
            this.cancelarEliminarAgente();
            this.cargarAgentes();
        });
    }

    iniciarArrastreOperador(id: number) {
        this.operadorArrastradoId = id;
    }

    permitirSoltarOperador(event: DragEvent) {
        event.preventDefault();
    }

    soltarOperadorDisponible(idObjetivo: number) {
        if (!this.operadorArrastradoId || this.operadorArrastradoId === idObjetivo) {
            return;
        }

        const origen = this.operadoresDisponibles.findIndex((o) => o.id === this.operadorArrastradoId);
        const destino = this.operadoresDisponibles.findIndex((o) => o.id === idObjetivo);
        if (origen < 0 || destino < 0) {
            return;
        }

        const [movido] = this.operadoresDisponibles.splice(origen, 1);
        this.operadoresDisponibles.splice(destino, 0, movido);

        this.ordenOperadoresIds = this.operadoresDisponibles.map((o) => o.id);
        this.guardarOrdenPersistido();
        this.aplicarOrdenVisual();
        this.operadorArrastradoId = null;
    }
}
