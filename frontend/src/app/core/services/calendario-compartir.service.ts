import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { DestinatarioCorreo, HistorialCorreo } from '../models/models';

export interface EnviarCalendarioPayload {
    destinatarios: string[];
    asunto: string;
    imagen_base64: string;
    nombre_archivo?: string;
    modulo_calendario?: string;
}

@Injectable({ providedIn: 'root' })
export class CalendarioCompartirService {
    private api = `${environment.apiUrl}/calendario-compartir`;

    constructor(private http: HttpClient) { }

    enviarCalendario(payload: EnviarCalendarioPayload): Observable<any> {
        return this.http.post<any>(`${this.api}/enviar`, payload, { withCredentials: true });
    }

    listarDestinatarios(activosSolo = true): Observable<DestinatarioCorreo[]> {
        return this.http.get<DestinatarioCorreo[]>(
            `${this.api}/destinatarios?activos_solo=${activosSolo ? 'true' : 'false'}`,
            { withCredentials: true },
        );
    }

    crearDestinatario(payload: { email: string; nombre?: string; activo?: boolean }): Observable<DestinatarioCorreo> {
        return this.http.post<DestinatarioCorreo>(`${this.api}/destinatarios`, payload, { withCredentials: true });
    }

    actualizarDestinatario(destinatarioId: number, payload: { nombre?: string; activo?: boolean }): Observable<DestinatarioCorreo> {
        return this.http.put<DestinatarioCorreo>(`${this.api}/destinatarios/${destinatarioId}`, payload, { withCredentials: true });
    }

    listarHistorial(limite = 100): Observable<HistorialCorreo[]> {
        return this.http.get<HistorialCorreo[]>(`${this.api}/historial?limite=${limite}`, { withCredentials: true });
    }

    eliminarHistorialItem(historialId: number): Observable<{ ok: boolean; eliminado_id: number }> {
        return this.http.delete<{ ok: boolean; eliminado_id: number }>(
            `${this.api}/historial/${historialId}`,
            { withCredentials: true },
        );
    }

    limpiarHistorial(mantenerUltimos = 0): Observable<{ ok: boolean; eliminados: number; mantenidos: number }> {
        return this.http.delete<{ ok: boolean; eliminados: number; mantenidos: number }>(
            `${this.api}/historial?mantener_ultimos=${Math.max(0, Math.trunc(mantenerUltimos || 0))}`,
            { withCredentials: true },
        );
    }
}
