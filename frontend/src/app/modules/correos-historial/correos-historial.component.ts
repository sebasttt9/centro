import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { DestinatarioCorreo, HistorialCorreo } from '../../core/models/models';
import { CalendarioCompartirService } from '../../core/services/calendario-compartir.service';
import { CALENDAR_MODULES } from '../../core/models/calendar-modules';

@Component({
    selector: 'app-correos-historial',
    standalone: true,
    imports: [CommonModule, FormsModule],
    templateUrl: './correos-historial.component.html',
    styleUrls: ['./correos-historial.component.css'],
})
export class CorreosHistorialComponent implements OnInit {
    destinatarios: DestinatarioCorreo[] = [];
    historial: HistorialCorreo[] = [];
    cargando = false;
    nuevoEmail = '';
    nuevoNombre = '';
    filtroEstado: '' | 'ENVIADO' | 'ERROR' | 'PENDIENTE' = '';
    limpiezaMantenerUltimos = 100;
    readonly calendarModules = CALENDAR_MODULES;

    constructor(private calendarioCompartirService: CalendarioCompartirService) { }

    ngOnInit(): void {
        void this.cargarTodo();
    }

    async cargarTodo(): Promise<void> {
        this.cargando = true;
        try {
            const [destinatarios, historial] = await Promise.all([
                firstValueFrom(this.calendarioCompartirService.listarDestinatarios(false)),
                firstValueFrom(this.calendarioCompartirService.listarHistorial(250)),
            ]);
            this.destinatarios = destinatarios || [];
            this.historial = historial || [];
        } finally {
            this.cargando = false;
        }
    }

    async crearDestinatario(): Promise<void> {
        const email = this.nuevoEmail.trim();
        if (!email) {
            alert('Ingrese un correo.');
            return;
        }
        try {
            await firstValueFrom(this.calendarioCompartirService.crearDestinatario({
                email,
                nombre: this.nuevoNombre.trim() || undefined,
                activo: true,
            }));
            this.nuevoEmail = '';
            this.nuevoNombre = '';
            await this.cargarTodo();
        } catch (error: any) {
            alert(error?.error?.detail || 'No se pudo guardar el destinatario.');
        }
    }

    async toggleDestinatario(destinatario: DestinatarioCorreo): Promise<void> {
        try {
            await firstValueFrom(
                this.calendarioCompartirService.actualizarDestinatario(destinatario.id, {
                    activo: !destinatario.activo,
                }),
            );
            destinatario.activo = !destinatario.activo;
        } catch (error: any) {
            alert(error?.error?.detail || 'No se pudo actualizar el destinatario.');
        }
    }

    getHistorialFiltrado(): HistorialCorreo[] {
        if (!this.filtroEstado) {
            return this.historial;
        }
        return this.historial.filter((item) => item.estado === this.filtroEstado);
    }

    getModuloNombre(key?: string | null): string {
        if (!key) {
            return 'N/A';
        }
        return this.calendarModules.find((m) => m.key === key)?.label || key;
    }

    async eliminarHistorialItem(item: HistorialCorreo): Promise<void> {
        if (!item?.id) return;
        const ok = confirm(`¿Eliminar este correo del historial?\n\nAsunto: ${item.asunto}`);
        if (!ok) return;
        try {
            await firstValueFrom(this.calendarioCompartirService.eliminarHistorialItem(item.id));
            this.historial = this.historial.filter((row) => row.id !== item.id);
        } catch (error: any) {
            alert(error?.error?.detail || 'No se pudo eliminar el correo del historial.');
        }
    }

    async limpiarHistorial(): Promise<void> {
        const mantener = Math.max(0, Math.trunc(Number(this.limpiezaMantenerUltimos) || 0));
        const mensaje = mantener > 0
            ? `¿Eliminar correos antiguos y mantener solo los últimos ${mantener}?`
            : '¿Eliminar todo el historial de correos?';
        if (!confirm(mensaje)) return;
        try {
            await firstValueFrom(this.calendarioCompartirService.limpiarHistorial(mantener));
            await this.cargarTodo();
        } catch (error: any) {
            alert(error?.error?.detail || 'No se pudo limpiar el historial.');
        }
    }
}
