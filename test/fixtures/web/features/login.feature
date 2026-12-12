Feature: Inicio de sesión

  @smoke
  Scenario: Ingreso con credenciales válidas
    Given abro la página de ingreso
    When ingreso con el usuario "demo"
    Then veo el tablero
