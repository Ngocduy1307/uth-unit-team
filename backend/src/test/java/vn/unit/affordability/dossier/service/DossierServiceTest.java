package vn.unit.affordability.dossier.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.dto.CreateDossierRequest;
import vn.unit.affordability.dossier.dto.DossierResponse;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DossierServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    private DossierService dossierService;

    @BeforeEach
    void setUp() {
        dossierService = new DossierService(dossierRepository);
    }

    @Test
    @DisplayName("Should create manual dossier without externalCaseId and auto-generate applicationId")
    void shouldCreateManualDossier() {
        CreateDossierRequest request = CreateDossierRequest.builder()
                .applicantName("Nguyen Van A")
                .applicantId("079201009999")
                .declaredMonthlyIncome(new BigDecimal("25000000"))
                .requestedAmount(new BigDecimal("100000000"))
                .requestedTenorMonths(24)
                .intakeSource("MANUAL")
                .build();

        when(dossierRepository.existsByApplicationId(anyString())).thenReturn(false);
        when(dossierRepository.save(any(Dossier.class))).thenAnswer(inv -> inv.getArgument(0));

        DossierResponse response = dossierService.createDossier(request);

        assertNotNull(response.getId());
        assertTrue(response.getApplicationId().startsWith("MANUAL-"));
        assertEquals("MANUAL", response.getIntakeSource());
        assertEquals("MANUAL", response.getBankCode());
        assertNull(response.getExternalCaseId());
        assertEquals(new BigDecimal("25000000"), response.getDeclaredMonthlyIncome());
    }
}
