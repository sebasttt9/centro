-- Trigger para actualizar resumen_motivo tras insertar/actualizar horas_mensuales
CREATE OR REPLACE FUNCTION actualizar_resumen_motivo() RETURNS TRIGGER AS $$
BEGIN
  -- Sumar horas por motivo y actualizar resumen_motivo
  INSERT INTO resumen_motivo (agente_id, anio, mes, motivo_id, horas, costo, creado_en)
  VALUES (NEW.agente_id, NEW.anio, NEW.mes, NEW.motivo_id, NEW.horas_extras, NEW.horas_extras * 6.74, NOW())
  ON CONFLICT (agente_id, anio, mes, motivo_id)
  DO UPDATE SET horas = resumen_motivo.horas + NEW.horas_extras, costo = resumen_motivo.costo + (NEW.horas_extras * 6.74);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_actualizar_resumen_motivo
AFTER INSERT OR UPDATE ON horas_mensuales
FOR EACH ROW EXECUTE FUNCTION actualizar_resumen_motivo();

-- Trigger para actualizar acumulado_anual tras insertar/actualizar horas_mensuales
CREATE OR REPLACE FUNCTION actualizar_acumulado_anual() RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO acumulado_anual (agente_id, anio, total_horas_extras, total_horas_suplementarias, total_horas_100, total_horas_50, total_horas_nocturnas, total_horas_25, total_horas_100_sin_nocturnas, creado_en)
  VALUES (NEW.agente_id, NEW.anio, NEW.horas_extras, NEW.horas_suplementarias, NEW.horas_100, NEW.horas_50, NEW.horas_nocturnas, NEW.horas_25, NEW.horas_100, NOW())
  ON CONFLICT (agente_id, anio)
  DO UPDATE SET 
    total_horas_extras = acumulado_anual.total_horas_extras + NEW.horas_extras,
    total_horas_suplementarias = acumulado_anual.total_horas_suplementarias + NEW.horas_suplementarias,
    total_horas_100 = acumulado_anual.total_horas_100 + NEW.horas_100,
    total_horas_50 = acumulado_anual.total_horas_50 + NEW.horas_50,
    total_horas_nocturnas = acumulado_anual.total_horas_nocturnas + NEW.horas_nocturnas,
    total_horas_25 = acumulado_anual.total_horas_25 + NEW.horas_25,
    total_horas_100_sin_nocturnas = acumulado_anual.total_horas_100_sin_nocturnas + NEW.horas_100;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_actualizar_acumulado_anual
AFTER INSERT OR UPDATE ON horas_mensuales
FOR EACH ROW EXECUTE FUNCTION actualizar_acumulado_anual();