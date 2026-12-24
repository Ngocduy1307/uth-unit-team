package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.CalculationResult;

import java.util.List;
import java.util.Optional;

@Repository
public interface CalculationResultRepository extends JpaRepository<CalculationResult, String> {

    List<CalculationResult> findByDossierIdOrderByAnalysisVersionDesc(String dossierId);

    Optional<CalculationResult> findFirstByDossierIdOrderByAnalysisVersionDesc(String dossierId);

    Optional<CalculationResult> findByDossierIdAndAnalysisVersion(String dossierId, Integer analysisVersion);
}
