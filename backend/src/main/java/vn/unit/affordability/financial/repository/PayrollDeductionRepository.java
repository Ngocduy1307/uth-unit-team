package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.PayrollDeduction;

import java.util.List;
import java.util.Optional;

@Repository
public interface PayrollDeductionRepository extends JpaRepository<PayrollDeduction, String> {

    List<PayrollDeduction> findByDossierIdOrderByPayPeriodAscCreatedAtAsc(String dossierId);

    Optional<PayrollDeduction> findByIdAndDossierId(String id, String dossierId);

    Optional<PayrollDeduction> findByIdempotencyKey(String idempotencyKey);
}
