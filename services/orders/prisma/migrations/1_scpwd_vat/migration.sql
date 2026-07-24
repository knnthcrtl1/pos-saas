-- AlterTable: SC/PWD discount + BIR VAT breakdown on orders
ALTER TABLE "orders" ADD COLUMN "vatableSalesCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "vatAmountCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "vatExemptSalesCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "zeroRatedSalesCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "discountCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "scPwdIdNumber" TEXT;
ALTER TABLE "orders" ADD COLUMN "scPwdName" TEXT;

-- AlterTable: per-line SC/PWD eligibility (alcohol/tobacco excluded)
ALTER TABLE "order_items" ADD COLUMN "scPwdEligible" BOOLEAN NOT NULL DEFAULT true;
