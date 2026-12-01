Feature: CI conservadora por alcance del PR
  Como responsable del repositorio quiero ejecutar las pruebas afectadas en un PR cubierto y conservar la suite completa en main.

  Scenario: Un PR cubierto conserva humo y todas las familias afectadas
    Given un mapa válido con humo fijo y familias explícitas
    When el diff verificable del PR solo contiene rutas de esas familias
    Then el selector devuelve el humo y los tests afectados sin duplicados

  Scenario: La selección falla hacia la suite completa
    When cambia una ruta sensible o desconocida, se mueve un archivo fuera de cobertura, falta la base o el mapa es inválido
    Then el selector devuelve el modo completo

  Scenario: main y nocturno ejecutan la batería completa
    When el evento es push, schedule o workflow_dispatch
    Then el selector devuelve el modo completo aunque las rutas estén cubiertas

  Scenario: Una incidencia por workflow sin duplicados ni resultados antiguos
    Given un fallo de main o de su ejecución nocturna
    When se reintenta la notificación
    Then se conserva una sola incidencia y su enlace al run
    And una recuperación la cierra y un resultado anterior no la reabre

  Scenario: Un aviso retrasado tras un reintento
    Given un intento fallido y un segundo intento correcto de la misma ejecución
    When llega el aviso del primer intento después del segundo
    Then el reportero descarta el aviso sin crear ni reabrir una incidencia

  Scenario: El proyecto nuevo hereda el aviso de diseño
    Given un repositorio creado a partir de la plantilla
    When termina su workflow de diseño en main
    Then el observador remite el resultado al reportero compartido
    And el proyecto conserva sus propias suscripciones al actualizar el arnés
