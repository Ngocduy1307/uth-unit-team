package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.IncomeSourceDecision;

import java.util.List;
import java.util.Optional;

@Repository
public interface IncomeSourceDecisionRepository extends JpaRepository<IncomeSourceDecision, String> {

    List<IncomeSourceDecision> findByDossierIdOrderByCreatedAtAsc(String dossierId);

    Optional<IncomeSourceDecision> findByDossierIdAndSourceKey(String dossierId, String sourceKey);
}
